import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectDataSource } from '@nestjs/typeorm'
import { DataSource, EntityManager } from 'typeorm'
import { AuctionEventsService } from 'src/auction/auction-events.service'
import { Auction } from 'src/auction/entities/auction.entity'
import { AuctionStatus } from 'src/auction/enums/auction-status.enum'
import { FulfillmentStatus } from 'src/auction/enums/fulfillment-status.enum'
import { settleToSeller } from 'src/handover/settlement'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Завершує лоти, час яких вийшов. Лот зберігається на площадці `pickupDays` діб (за замовчуванням 10), а кошти
 * переможця лишаються в резерві (ескроу): продавцю їх зараховує HandoverService після видачі лота за кодом.
 * Якщо переможець не забрав лот за цей строк, той самий сервіс переводить лот у власність площадки
 * (`forfeited`): оплата переможцю не повертається й зараховується продавцю.
 * Кожен лот обробляється в окремій транзакції; SKIP LOCKED дозволяє безпечно запускати кілька інстансів
 * і не чекати на лоти, на які саме зараз роблять ставку (така ставка може продовжити аукціон).
 */
@Injectable()
export class AuctionFinalizerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuctionFinalizerService.name)
  private timer?: NodeJS.Timeout
  private running = false

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly events: AuctionEventsService
  ) {}

  onModuleInit() {
    const intervalMs = this.config.getOrThrow<number>('finalizerIntervalMs')
    if (intervalMs <= 0) return
    this.timer = setInterval(() => void this.tick(), intervalMs)
  }

  onModuleDestroy() {
    clearInterval(this.timer)
  }

  private async tick() {
    if (this.running) return // попередній прохід ще триває
    this.running = true
    try {
      const count = await this.finalizeDue()
      if (count) this.logger.log(`Завершено лотів: ${count}`)
      const forfeited = await this.forfeitExpired()
      if (forfeited) this.logger.log(`Лотів перейшло у власність площадки: ${forfeited}`)
    } catch (e) {
      this.logger.error('Помилка завершення лотів', e instanceof Error ? e.stack : String(e))
    } finally {
      this.running = false
    }
  }

  /** Завершує всі прострочені лоти по одному; повертає кількість завершених */
  async finalizeDue(): Promise<number> {
    let count = 0
    for (;;) {
      const ended = await this.dataSource.transaction((manager) => this.finalizeNext(manager))
      if (!ended) break
      count++
      this.events.publish({ type: 'ended', ...ended }) // після коміту
    }
    return count
  }

  /** Лоти, які не забрали за строк зберігання, переходять у власність площадки; повертає їх кількість */
  async forfeitExpired(): Promise<number> {
    let count = 0
    for (;;) {
      const auctionId = await this.dataSource.transaction((manager) => this.forfeitNext(manager))
      if (!auctionId) break
      count++
      this.events.publish({ type: 'forfeited', auctionId }) // після коміту
    }
    return count
  }

  private async forfeitNext(manager: EntityManager): Promise<string | null> {
    const auction = await manager
      .createQueryBuilder(Auction, 'a')
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .where('a.fulfillment = :f AND a.pickup_deadline <= :now', { f: FulfillmentStatus.PENDING, now: new Date() })
      .orderBy('a.pickup_deadline', 'ASC')
      .getOne()
    if (!auction) return null

    await settleToSeller(manager, auction)
    await manager.update(Auction, auction.id, { fulfillment: FulfillmentStatus.FORFEITED })
    return auction.id
  }

  private async finalizeNext(
    manager: EntityManager
  ): Promise<{ auctionId: string; currentPrice: number; winnerId: string | null } | null> {
    const auction = await manager
      .createQueryBuilder(Auction, 'a')
      .setLock('pessimistic_write')
      .setOnLocked('skip_locked')
      .where('a.status = :status AND a.ends_at <= :now', { status: AuctionStatus.ACTIVE, now: new Date() })
      .orderBy('a.ends_at', 'ASC')
      .getOne()
    if (!auction) return null

    await manager.update(Auction, auction.id, {
      status: AuctionStatus.ENDED,
      fulfillment: auction.currentBidderId ? FulfillmentStatus.PENDING : FulfillmentStatus.NONE,
      // Строк рахується від фактичного кінця аукціону (з урахуванням продовження останніми ставками)
      pickupDeadline: auction.currentBidderId
        ? new Date(auction.endsAt.getTime() + this.config.getOrThrow<number>('pickupDays') * DAY_MS)
        : null
    })
    return { auctionId: auction.id, currentPrice: auction.currentPrice, winnerId: auction.currentBidderId }
  }
}
