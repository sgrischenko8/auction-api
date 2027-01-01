import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm'
import { DataSource, EntityManager, In, Repository } from 'typeorm'
import { AuctionEventsService } from 'src/auction/auction-events.service'
import { Auction } from 'src/auction/entities/auction.entity'
import { AuctionStatus } from 'src/auction/enums/auction-status.enum'
import { Bid } from 'src/bid/entities/bid.entity'
import { PG_UNIQUE_VIOLATION } from 'src/common/constants'
import { TakeAndSkipDto } from 'src/common/dto/take-and-skip.dto'
import { User } from 'src/user/entities/user.entity'

/** Ставка в останні N мс продовжує аукціон до now + N (anti-sniping) */
const ANTI_SNIPING_WINDOW_MS = 30_000

@Injectable()
export class BidService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(Bid) private readonly bids: Repository<Bid>,
    @InjectRepository(Auction) private readonly auctions: Repository<Auction>,
    private readonly events: AuctionEventsService,
    private readonly config: ConfigService
  ) {}

  /**
   * Історія ставок. id учасника НЕ віддається: інакше анонімного учасника можна було б впізнати за його id
   * у ставках з інших лотів. Публічно видно лише ім'я (або «анонім») і прапорець `own` для глядача.
   */
  async history(auctionId: string, dto: TakeAndSkipDto, viewerId?: string) {
    const [rows, total] = await this.bids.findAndCount({
      where: { auctionId },
      relations: { bidder: true },
      // amount строго зростає в межах лота; created_at (початок транзакції) не гарантує порядок фіксації
      order: { amount: 'DESC' },
      take: dto.take,
      skip: dto.skip,
      select: { id: true, bidderId: true, amount: true, createdAt: true, anonymous: true, bidder: { name: true } }
    })
    const items = rows.map((b) => ({
      id: b.id,
      amount: b.amount,
      createdAt: b.createdAt,
      anonymous: b.anonymous,
      bidderName: b.anonymous ? null : b.bidder.name,
      own: !!viewerId && b.bidderId === viewerId
    }))
    return { items, total }
  }

  async placeBid(bidderId: string, auctionId: string, amount: number, idempotencyKey: string, anonymous = false) {
    const existing = await this.findByKey(bidderId, idempotencyKey)
    if (existing) return this.replay(existing, auctionId, amount)

    try {
      const { result, created } = await this.dataSource.transaction((manager) =>
        this.place(manager, bidderId, auctionId, amount, idempotencyKey, anonymous)
      )
      // Лише після коміту: підписники ніколи не бачать ставку, яка могла б відкотитись; повтор подію не шле
      if (created) {
        this.events.publish({
          type: 'bid',
          auctionId,
          bidId: result.bid.id,
          currentPrice: result.auction.currentPrice,
          currentBidderId: bidderId,
          endsAt: result.auction.endsAt
        })
      }
      return result
    } catch (e) {
      if (e?.driverError?.code !== PG_UNIQUE_VIOLATION) throw e
      // Два запити з одним ключем пройшли першу перевірку одночасно: виграв один, інший отримує його результат
      const winner = await this.findByKey(bidderId, idempotencyKey)
      if (winner) return this.replay(winner, auctionId, amount)
      throw new ConflictException('BID_CONFLICT')
    }
  }

  private async place(
    manager: EntityManager,
    bidderId: string,
    auctionId: string,
    amount: number,
    key: string,
    wantsAnonymous: boolean
  ) {
    // Порядок блокувань завжди однаковий (лот → користувачі за id), тому взаємних блокувань (deadlock) немає.
    // Під READ COMMITTED FOR UPDATE чекає на конкурента і після цього читає вже актуальний рядок.
    const auction = await manager.findOne(Auction, { where: { id: auctionId }, lock: { mode: 'pessimistic_write' } })
    if (!auction) throw new NotFoundException('NOT_FOUND')

    // Перевірка ключа ідемпотентності саме тут, під блокуванням лота: паралельні повтори з одним ключем
    // встигають пройти швидку перевірку в placeBid, але тут вже бачать ставку, яку зафіксував переможець гонки.
    const duplicate = await manager.findOne(Bid, { where: { bidderId, idempotencyKey: key } })
    if (duplicate) return { created: false, result: this.replayResult(duplicate, auctionId, amount, auction) }

    if (auction.sellerId === bidderId) throw new ForbiddenException('OWN_AUCTION')

    const now = new Date()
    if (auction.status !== AuctionStatus.ACTIVE) throw new ConflictException('AUCTION_NOT_ACTIVE')
    if (now >= auction.endsAt) throw new ConflictException('AUCTION_ENDED')

    const minAmount = auction.currentBidderId ? auction.currentPrice + auction.minStep : auction.startingPrice
    if (amount < minAmount) throw new ConflictException({ statusCode: 409, message: 'BID_TOO_LOW', minAmount })

    const prevLeaderId = auction.currentBidderId
    const userIds = [...new Set([bidderId, prevLeaderId].filter(Boolean))].sort()
    const users = new Map(
      (
        await manager.find(User, {
          where: { id: In(userIds) },
          order: { id: 'ASC' },
          lock: { mode: 'pessimistic_write' }
        })
      ).map((u) => [u.id, u])
    )
    const bidder = users.get(bidderId)
    if (!bidder) throw new UnauthorizedException('NOT_AUTHORIZED')

    // Анонімність купується один раз на лот і далі діє на всі ставки користувача в ньому (випадково розкритись
    // наступною ставкою неможливо). Перевірка під блокуванням лота: паралельні ставки платять за неї рівно раз.
    const alreadyAnonymous = await manager.exists(Bid, { where: { auctionId, bidderId, anonymous: true } })
    const anonymous = wantsAnonymous || alreadyAnonymous
    const fee = anonymous && !alreadyAnonymous ? this.config.getOrThrow<number>('anonymityFee') : 0

    // Кошти під ставку резервуються; лідер, що підвищує власну ставку, резервує лише різницю.
    // Плата за анонімність списується одразу й не повертається, але вільних коштів має вистачити і на неї.
    const raisesOwnBid = prevLeaderId === bidderId
    const toReserve = raisesOwnBid ? amount - auction.currentPrice : amount
    if (bidder.balance - bidder.reserved - fee < toReserve) throw new UnprocessableEntityException('INSUFFICIENT_FUNDS')

    await manager.update(User, bidderId, { reserved: bidder.reserved + toReserve, balance: bidder.balance - fee })
    if (prevLeaderId && !raisesOwnBid) {
      // Попередній лідер втратив лідерство: резерв повертається
      const prev = users.get(prevLeaderId)!
      await manager.update(User, prevLeaderId, { reserved: prev.reserved - auction.currentPrice })
    }

    const bid = await manager.save(
      manager.create(Bid, { auctionId, bidderId, amount, idempotencyKey: key, anonymous, anonymityFee: fee })
    )

    const remaining = auction.endsAt.getTime() - now.getTime()
    const endsAt =
      remaining < ANTI_SNIPING_WINDOW_MS ? new Date(now.getTime() + ANTI_SNIPING_WINDOW_MS) : auction.endsAt
    await manager.update(Auction, auctionId, {
      currentPrice: amount,
      currentBidderId: bidderId,
      endsAt,
      bidCount: auction.bidCount + 1
    })

    return {
      created: true,
      result: {
        bid: { id: bid.id, auctionId, amount, createdAt: bid.createdAt, anonymous, anonymityFee: fee },
        auction: { currentPrice: amount, hasBids: true, isLeader: true, endsAt }
      }
    }
  }

  private findByKey(bidderId: string, idempotencyKey: string) {
    return this.bids.findOne({ where: { bidderId, idempotencyKey } })
  }

  private async replay(existing: Bid, auctionId: string, amount: number) {
    const auction = await this.auctions.findOneOrFail({ where: { id: existing.auctionId } })
    return this.replayResult(existing, auctionId, amount, auction)
  }

  private replayResult(existing: Bid, auctionId: string, amount: number, auction: Auction) {
    // Той самий ключ з іншими параметрами — помилка клієнта, а не повтор
    if (existing.auctionId !== auctionId || existing.amount !== amount) {
      throw new UnprocessableEntityException('IDEMPOTENCY_KEY_REUSED')
    }
    return {
      bid: {
        id: existing.id,
        auctionId,
        amount,
        createdAt: existing.createdAt,
        anonymous: existing.anonymous,
        anonymityFee: existing.anonymityFee
      },
      auction: {
        currentPrice: auction.currentPrice,
        hasBids: auction.currentBidderId !== null,
        isLeader: auction.currentBidderId === existing.bidderId,
        endsAt: auction.endsAt
      }
    }
  }

  static requireKey(key: string | undefined): string {
    if (!key || key.length > 128) throw new BadRequestException('IDEMPOTENCY_KEY_REQUIRED')
    return key
  }
}
