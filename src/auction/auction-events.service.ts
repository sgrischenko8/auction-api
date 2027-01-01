import { Injectable } from '@nestjs/common'
import { Observable, Subject } from 'rxjs'

export type AuctionEvent =
  | { type: 'bid'; auctionId: string; bidId: string; currentPrice: number; currentBidderId: string; endsAt: Date }
  | { type: 'ended'; auctionId: string; currentPrice: number; winnerId: string | null }
  /** Продавець підтвердив передачу: гроші зараховано */
  | { type: 'delivered'; auctionId: string }
  /** Строк зберігання минув: лот став власністю площадки */
  | { type: 'forfeited'; auctionId: string }

/**
 * Шина подій лотів у межах одного процесу. Події публікуються ЛИШЕ після коміту транзакції.
 * Для кількох інстансів цей сервіс замінюється на Postgres LISTEN/NOTIFY або Redis pub/sub без зміни споживачів.
 */
@Injectable()
export class AuctionEventsService {
  private readonly subject = new Subject<AuctionEvent>()

  readonly stream: Observable<AuctionEvent> = this.subject.asObservable()

  publish(event: AuctionEvent) {
    this.subject.next(event)
  }
}
