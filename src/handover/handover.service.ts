import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  UnprocessableEntityException
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, EntityManager } from 'typeorm'
import { AuctionEventsService } from 'src/auction/auction-events.service'
import { Auction } from 'src/auction/entities/auction.entity'
import { AuctionStatus } from 'src/auction/enums/auction-status.enum'
import { FulfillmentStatus } from 'src/auction/enums/fulfillment-status.enum'
import { codesMatch, handoverCode } from 'src/handover/handover-code.util'
import { settleToSeller } from 'src/handover/settlement'
import { User } from 'src/user/entities/user.entity'

/** Після стількох хибних кодів підтвердження блокується: 6 цифр інакше підібрати за хвилини */
export const MAX_HANDOVER_ATTEMPTS = 5

type ConfirmOutcome =
  { kind: 'delivered'; fresh: boolean } | { kind: 'wrong'; attemptsLeft: number } | { kind: 'locked' }

/**
 * Лот зберігається на площадці. Переможець приходить за ним з кодом видачі, оператор площадки вводить код,
 * і лише тоді кошти переходять продавцю. Не забрали за строк зберігання: див. AuctionFinalizerService.forfeitExpired.
 */
@Injectable()
export class HandoverService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly events: AuctionEventsService
  ) {}

  /**
   * Переможець бачить код, оператор площадки бачить спроби, продавець бачить лише статус; усі інші отримують 403.
   * Усі ролі бачать кінець строку зберігання.
   */
  async view(userId: string, auctionId: string) {
    const auction = await this.load(this.dataSource.manager, auctionId, false)
    this.assertHandoverAvailable(auction)
    const common = { fulfillment: auction.fulfillment, pickupDeadline: auction.pickupDeadline }

    if (userId === auction.currentBidderId) {
      const pending = auction.fulfillment === FulfillmentStatus.PENDING
      return { role: 'winner' as const, ...common, code: pending ? this.code(auction) : null }
    }
    if (await this.isOperator(this.dataSource.manager, userId)) {
      return {
        role: 'operator' as const,
        ...common,
        attemptsLeft: Math.max(0, MAX_HANDOVER_ATTEMPTS - auction.handoverAttempts)
      }
    }
    if (userId === auction.sellerId) return { role: 'seller' as const, ...common }
    throw new ForbiddenException('NOT_PARTICIPANT')
  }

  async confirm(operatorId: string, auctionId: string, code: string) {
    // Хибна спроба має зберегтись, тому помилку кидаємо вже ПІСЛЯ коміту транзакції
    const outcome = await this.dataSource.transaction((manager) =>
      this.confirmInTransaction(manager, operatorId, auctionId, code)
    )

    if (outcome.kind === 'wrong') {
      throw new UnprocessableEntityException({
        statusCode: 422,
        message: 'WRONG_CODE',
        attemptsLeft: outcome.attemptsLeft
      })
    }
    if (outcome.kind === 'locked')
      throw new HttpException({ statusCode: 423, message: 'HANDOVER_LOCKED' }, HttpStatus.LOCKED)
    // Повтор підтвердження подію не шле: переможець уже її отримав
    if (outcome.fresh) this.events.publish({ type: 'delivered', auctionId }) // після коміту
    return { fulfillment: FulfillmentStatus.DELIVERED }
  }

  private async confirmInTransaction(
    manager: EntityManager,
    operatorId: string,
    auctionId: string,
    code: string
  ): Promise<ConfirmOutcome> {
    if (!(await this.isOperator(manager, operatorId))) throw new ForbiddenException('NOT_OPERATOR')
    // Порядок блокувань той самий, що в ставках і завершувачі: лот → користувачі за id
    const auction = await this.load(manager, auctionId, true)
    this.assertHandoverAvailable(auction)
    // Власний лот оператор видати не може: переможець і видавач мають бути різними людьми
    if (operatorId === auction.currentBidderId) throw new ForbiddenException('NOT_OPERATOR')

    // Повторне підтвердження (повтор запиту після обриву) безпечне: гроші вже зараховано
    if (auction.fulfillment === FulfillmentStatus.DELIVERED) return { kind: 'delivered', fresh: false }
    // Строк минув (навіть якщо завершувач ще не встиг це зафіксувати): лот уже належить площадці
    if (
      auction.fulfillment === FulfillmentStatus.FORFEITED ||
      (auction.pickupDeadline && auction.pickupDeadline <= new Date())
    ) {
      throw new ConflictException('PICKUP_EXPIRED')
    }
    if (auction.handoverAttempts >= MAX_HANDOVER_ATTEMPTS) return { kind: 'locked' }

    if (!codesMatch(this.code(auction), code)) {
      const used = auction.handoverAttempts + 1
      await manager.update(Auction, auctionId, { handoverAttempts: used })
      return { kind: 'wrong', attemptsLeft: MAX_HANDOVER_ATTEMPTS - used }
    }

    // Ескроу: резерв переможця стає оплатою, гроші зараховуються продавцю
    await settleToSeller(manager, auction)
    await manager.update(Auction, auctionId, { fulfillment: FulfillmentStatus.DELIVERED, deliveredAt: new Date() })
    return { kind: 'delivered', fresh: true }
  }

  private async isOperator(manager: EntityManager, userId: string) {
    const user = await manager.findOne(User, { where: { id: userId }, select: { id: true, email: true } })
    return !!user && this.config.getOrThrow<string[]>('operatorEmails').includes(user.email.toLowerCase())
  }

  private async load(manager: EntityManager, auctionId: string, lock: boolean) {
    const query = manager
      .createQueryBuilder(Auction, 'a')
      .addSelect('a.handoverAttempts') // колонка з select:false, у публічні відповіді не потрапляє
      .where('a.id = :auctionId', { auctionId })
    if (lock) query.setLock('pessimistic_write')
    const auction = await query.getOne()
    if (!auction) throw new NotFoundException('NOT_FOUND')
    return auction
  }

  private assertHandoverAvailable(auction: Auction) {
    if (auction.status !== AuctionStatus.ENDED || !auction.currentBidderId) {
      throw new ConflictException('HANDOVER_NOT_AVAILABLE')
    }
  }

  private code(auction: Auction) {
    return handoverCode(this.config.getOrThrow<string>('handoverSecret'), auction.id, auction.currentBidderId!)
  }
}
