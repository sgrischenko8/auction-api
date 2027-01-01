import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm'
import { Auction } from 'src/auction/entities/auction.entity'
import { moneyTransformer } from 'src/common/transformers/money.transformer'
import { User } from 'src/user/entities/user.entity'

@Entity('bids')
// Друга лінія захисту від гонок: дві однакові ставки на один лот неможливі навіть при помилці в логіці
@Index(['auctionId', 'amount'], { unique: true })
// Idempotency: повторний запит з тим самим ключем від того ж користувача не створює дубль
@Index(['bidderId', 'idempotencyKey'], { unique: true })
@Index(['auctionId', 'createdAt'])
export class Bid {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @ManyToOne(() => Auction, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'auction_id' })
  auction: Auction

  @Column({ name: 'auction_id' })
  auctionId: string

  @ManyToOne(() => User, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'bidder_id' })
  bidder: User

  @Column({ name: 'bidder_id' })
  bidderId: string

  /** Сума ставки, у копійках */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  amount: number

  /** Ставка зроблена анонімно: публічно показується як «Анонім», id учасника не віддається */
  @Column({ default: false })
  anonymous: boolean

  /** Плата за анонімність, списана з цією ставкою (лише з першою анонімною ставкою користувача в лоті) */
  @Column({ name: 'anonymity_fee', type: 'bigint', default: 0, transformer: moneyTransformer })
  anonymityFee: number

  @Column({ name: 'idempotency_key' })
  idempotencyKey: string

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date
}
