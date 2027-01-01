import { EntityManager, In } from 'typeorm'
import { Auction } from 'src/auction/entities/auction.entity'
import { User } from 'src/user/entities/user.entity'

/**
 * Розрахунок за лот: резерв переможця стає оплатою, гроші зараховуються продавцю.
 * Викликається з видачі та зі спливу строку зберігання, обидва під блокуванням лота.
 * Користувачів блокуємо за порядком id, як у ставках: однаковий порядок виключає deadlock.
 */
export async function settleToSeller(manager: EntityManager, auction: Auction) {
  const winnerId = auction.currentBidderId!
  const ids = [winnerId, auction.sellerId].sort()
  const users = new Map(
    (
      await manager.find(User, { where: { id: In(ids) }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' } })
    ).map((u) => [u.id, u])
  )
  const winner = users.get(winnerId)!
  const seller = users.get(auction.sellerId)!
  const price = auction.currentPrice
  await manager.update(User, winner.id, { balance: winner.balance - price, reserved: winner.reserved - price })
  await manager.update(User, seller.id, { balance: seller.balance + price })
}
