import { BadRequestException, Injectable, MessageEvent, NotFoundException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { InjectRepository } from '@nestjs/typeorm'
import {
  concat,
  filter,
  finalize,
  interval,
  map,
  merge,
  Observable,
  of,
  ReplaySubject,
  takeUntil,
  takeWhile
} from 'rxjs'
import { Repository } from 'typeorm'
import { AuctionEvent, AuctionEventsService } from 'src/auction/auction-events.service'
import { CreateAuctionDto } from 'src/auction/dto/create-auction.dto'
import { ListAuctionsDto } from 'src/auction/dto/list-auctions.dto'
import { Auction } from 'src/auction/entities/auction.entity'
import { AuctionStatus } from 'src/auction/enums/auction-status.enum'
import { FulfillmentStatus } from 'src/auction/enums/fulfillment-status.enum'

const DEFAULT_MIN_STEP = 100
const MIN_DURATION_MS = 60_000
const HEARTBEAT_MS = 15_000

@Injectable()
export class AuctionService {
  constructor(
    @InjectRepository(Auction) private readonly auctions: Repository<Auction>,
    private readonly events: AuctionEventsService,
    private readonly config: ConfigService
  ) {}

  /**
   * Публічне представлення лота. id лідера НЕ віддається (інакше анонімного учасника можна впізнати): глядач бачить
   * лише `hasBids` і власний `isLeader`. `anonymityFee` потрібна формі ставки, щоб показати вартість анонімності.
   */
  private toView(auction: Auction, viewerId?: string) {
    const { currentBidderId, ...rest } = auction
    return {
      ...rest,
      hasBids: currentBidderId !== null,
      isLeader: !!viewerId && currentBidderId === viewerId,
      anonymityFee: this.config.getOrThrow<number>('anonymityFee')
    }
  }

  async create(sellerId: string, dto: CreateAuctionDto) {
    const now = new Date()
    if (dto.endsAt.getTime() - now.getTime() < MIN_DURATION_MS) throw new BadRequestException('NOT_CREATED')
    const created = await this.auctions.save(
      this.auctions.create({
        title: dto.title,
        description: dto.description ?? '',
        status: AuctionStatus.ACTIVE,
        startingPrice: dto.startingPrice,
        currentPrice: dto.startingPrice,
        minStep: dto.minStep ?? DEFAULT_MIN_STEP,
        sellerId,
        currentBidderId: null,
        startsAt: now,
        endsAt: dto.endsAt
      })
    )
    return this.toView(created, sellerId)
  }

  async list(dto: ListAuctionsDto, viewerId?: string) {
    const query = this.auctions.createQueryBuilder('a')
    if (dto.status) query.where('a.status = :status', { status: dto.status })
    const [items, total] = await query
      // active раніше за ended (порядок значень enum)
      .orderBy('a.status', 'ASC')
      // активні: найближчі до завершення першими; завершені: найновіші першими (інакше свіжі випадають зі сторінки)
      .addOrderBy(
        `CASE WHEN a.status = 'ended' THEN -EXTRACT(EPOCH FROM a.ends_at) ELSE EXTRACT(EPOCH FROM a.ends_at) END`
      )
      .addOrderBy('a.id')
      .take(dto.take)
      .skip(dto.skip)
      .getManyAndCount()
    return { items: items.map((a) => this.toView(a, viewerId)), total }
  }

  /**
   * SSE-потік лота: спочатку `snapshot` з поточним станом, далі `bid` та `ended`, плюс `ping` для підтримки з'єднання.
   * Підписка на події відкривається ДО читання знімка, щоб не загубити ставку між ними;
   * буферизовані події, не новіші за знімок, відкидаються.
   */
  async stream(id: string): Promise<Observable<MessageEvent>> {
    const buffer = new ReplaySubject<AuctionEvent>()
    const subscription = this.events.stream.pipe(filter((e) => e.auctionId === id)).subscribe(buffer)
    let auction: Auction
    try {
      auction = await this.get(id)
    } catch (e) {
      subscription.unsubscribe()
      throw e
    }

    const snapshot: MessageEvent = {
      type: 'snapshot',
      data: {
        auctionId: id,
        status: auction.status,
        currentPrice: auction.currentPrice,
        hasBids: auction.currentBidderId !== null,
        endsAt: auction.endsAt,
        fulfillment: auction.fulfillment,
        pickupDeadline: auction.pickupDeadline
      }
    }
    // Завершений лот із переможцем лишає потік відкритим до підтвердження передачі (подія `delivered`)
    const awaitingHandover = auction.status === AuctionStatus.ENDED && auction.fulfillment === FulfillmentStatus.PENDING
    if (auction.status === AuctionStatus.ENDED && !awaitingHandover) {
      subscription.unsubscribe()
      return of(snapshot)
    }

    // Без лідера в знімку будь-яка ставка новіша (перша дорівнює стартовій ціні); далі ціна строго зростає
    const isNewerThanSnapshot = (price: number) => auction.currentBidderId === null || price > auction.currentPrice
    // Потік закривається, коли лот остаточно завершено: видано, власність площадки або без переможця
    const isFinal = (e: AuctionEvent) =>
      e.type === 'delivered' || e.type === 'forfeited' || (e.type === 'ended' && !e.winnerId)
    const final$ = buffer.pipe(filter(isFinal))
    const live$ = buffer.pipe(
      filter((e) => e.type !== 'bid' || isNewerThanSnapshot(e.currentPrice)),
      takeWhile((e) => !isFinal(e), true),
      map((e): MessageEvent => ({ type: e.type, data: AuctionService.publicEvent(e) }))
    )
    const heartbeat$ = interval(HEARTBEAT_MS).pipe(
      takeUntil(final$),
      map((): MessageEvent => ({ type: 'ping', data: {} }))
    )
    return concat(of(snapshot), merge(live$, heartbeat$)).pipe(finalize(() => subscription.unsubscribe()))
  }

  /** Подія для клієнтів без id учасників: переможець зводиться до `hasWinner`, а лідерство клієнт дізнається сам */
  private static publicEvent(e: AuctionEvent) {
    if (e.type === 'bid') {
      const { currentBidderId: _leader, ...rest } = e // eslint-disable-line @typescript-eslint/no-unused-vars
      return rest
    }
    if (e.type === 'ended') {
      const { winnerId, ...rest } = e
      return { ...rest, hasWinner: winnerId !== null }
    }
    return e
  }

  async view(id: string, viewerId?: string) {
    return this.toView(await this.get(id), viewerId)
  }

  async get(id: string) {
    const auction = await this.auctions.findOne({ where: { id } })
    if (!auction) throw new NotFoundException('NOT_FOUND')
    return auction
  }
}
