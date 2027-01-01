import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Generated,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn
} from 'typeorm'
import { moneyTransformer } from 'src/common/transformers/money.transformer'
import { AuctionStatus } from 'src/auction/enums/auction-status.enum'
import { FulfillmentStatus } from 'src/auction/enums/fulfillment-status.enum'
import { User } from 'src/user/entities/user.entity'

@Entity('auctions')
@Index(['status', 'endsAt'])
@Check('"current_price" >= "starting_price"')
export class Auction {
  @PrimaryGeneratedColumn('uuid')
  id: string

  /** Зрозумілий людині номер лота (послідовність у БД); id лишається внутрішнім ключем */
  @Column({ type: 'int', unique: true })
  @Generated('increment')
  number: number

  @Column()
  title: string

  @Column({ type: 'text', default: '' })
  description: string

  @Column({ type: 'enum', enum: AuctionStatus, default: AuctionStatus.DRAFT })
  status: AuctionStatus

  /** Стартова ціна, у копійках */
  @Column({ name: 'starting_price', type: 'bigint', transformer: moneyTransformer })
  startingPrice: number

  /** Поточна найвища ставка (або стартова, якщо ставок немає), у копійках */
  @Column({ name: 'current_price', type: 'bigint', transformer: moneyTransformer })
  currentPrice: number

  /** Мінімальний крок підвищення ставки, у копійках */
  @Column({ name: 'min_step', type: 'bigint', default: 100, transformer: moneyTransformer })
  minStep: number

  @ManyToOne(() => User, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'seller_id' })
  seller: User

  @Column({ name: 'seller_id' })
  sellerId: string

  /** Поточний лідер; null, поки немає ставок */
  @ManyToOne(() => User, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'current_bidder_id' })
  currentBidder: User | null

  @Column({ name: 'current_bidder_id', type: 'uuid', nullable: true })
  currentBidderId: string | null

  @Column({ name: 'starts_at', type: 'timestamptz' })
  startsAt: Date

  @Column({ name: 'ends_at', type: 'timestamptz' })
  endsAt: Date

  /** Етап передачі лота переможцю (ескроу до підтвердження кодом видачі) */
  @Column({ type: 'enum', enum: FulfillmentStatus, default: FulfillmentStatus.NONE })
  fulfillment: FulfillmentStatus

  /** Хибні спроби коду видачі. select:false: у публічні відповіді не потрапляє, читається явно в HandoverService */
  @Column({ name: 'handover_attempts', type: 'int', default: 0, select: false })
  handoverAttempts: number

  /** Кінець зберігання лота на площадці; після нього непереданий лот переходить у власність площадки */
  @Column({ name: 'pickup_deadline', type: 'timestamptz', nullable: true })
  pickupDeadline: Date | null

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt: Date | null

  /** Кількість ставок: лічильник змінюється в тій самій транзакції, що й ставка */
  @Column({ name: 'bid_count', type: 'int', default: 0 })
  bidCount: number

  /** Для optimistic locking */
  @VersionColumn()
  version: number

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date
}
