import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm'
import { moneyTransformer } from 'src/common/transformers/money.transformer'

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column({ unique: true })
  email: string

  @Column({ name: 'password_hash' })
  passwordHash: string

  @Column()
  name: string

  /** Доступний баланс, у копійках */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  balance: number

  /** Заморожені кошти під активні ставки, у копійках */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  reserved: number

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date
}
