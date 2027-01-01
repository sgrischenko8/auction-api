import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import { DataSource } from 'typeorm'
import { AppModule } from 'src/app.module'
import { configureApp } from 'src/app.setup'
import { AuctionFinalizerService } from 'src/auction/auction-finalizer.service'
import { AuctionService } from 'src/auction/auction.service'

/**
 * Тести на гонки. Працюють з реальним Postgres (з .env): конкурентність і блокування
 * неможливо перевірити на моках. Кожен тест створює власних користувачів і лоти.
 * Фоновий завершувач вимкнено, завершення викликається вручну.
 */
process.env.FINALIZER_INTERVAL_MS = '0'
process.env.RUN_MIGRATIONS = 'false' // міграції виконує npm-скрипт перед тестами

type Account = { id: string; token: string; balance: number }

describe('Конкурентні ставки', () => {
  let app: NestFastifyApplication
  let db: DataSource
  let finalizer: AuctionFinalizerService
  let operator: Account
  const operatorEmail = `operator-${Date.now()}@auction.test`
  const run = Date.now()
  let seq = 0

  beforeAll(async () => {
    process.env.OPERATOR_EMAILS = operatorEmail // оператор площадки: єдиний, хто видає лоти за кодом
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter())
    configureApp(app)
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
    db = app.get(DataSource)
    finalizer = app.get(AuctionFinalizerService)
    operator = await register(operatorEmail)
  })

  afterAll(async () => {
    await app.close()
  })

  async function call(method: 'GET' | 'POST', url: string, opts: { token?: string; body?: object; key?: string } = {}) {
    const res = await app.inject({
      method,
      url,
      payload: opts.body,
      headers: {
        ...(opts.token && { authorization: `Bearer ${opts.token}` }),
        ...(opts.key && { 'idempotency-key': opts.key })
      }
    })
    return { status: res.statusCode, body: res.json() }
  }

  async function register(email?: string): Promise<Account> {
    const n = ++seq
    const { status, body } = await call('POST', '/auth/register', {
      body: { email: email ?? `race-${run}-${n}@test.io`, password: 'password123', name: `User ${n}` }
    })
    expect(status).toBe(201)
    return { id: body.user.id, token: body.accessToken, balance: body.user.balance }
  }

  async function createAuction(seller: Account, startingPrice = 1000) {
    const { status, body } = await call('POST', '/auctions', {
      token: seller.token,
      body: { title: 'Race', startingPrice, minStep: 100, endsAt: new Date(Date.now() + 3600_000).toISOString() }
    })
    expect(status).toBe(201)
    return body.id as string
  }

  const bid = (user: Account, auctionId: string, amount: number, key: string = randomUUID()) =>
    call('POST', `/auctions/${auctionId}/bids`, { token: user.token, body: { amount }, key })

  async function money(userId: string) {
    const [row] = await db.query(
      'SELECT balance::bigint AS balance, reserved::bigint AS reserved FROM users WHERE id = $1',
      [userId]
    )
    return { balance: Number(row.balance), reserved: Number(row.reserved) }
  }

  async function savedBids(auctionId: string) {
    const rows = await db.query('SELECT amount::bigint AS amount FROM bids WHERE auction_id = $1 ORDER BY amount', [
      auctionId
    ])
    return rows.map((r) => Number(r.amount))
  }

  it('30 різних ставок одночасно: виграє найвища, ціна строго зростає, резерв лише в лідера', async () => {
    const seller = await register()
    const bidders = await Promise.all(Array.from({ length: 30 }, () => register()))
    const auctionId = await createAuction(seller)

    const results = await Promise.all(bidders.map((u, i) => bid(u, auctionId, 1000 + i * 100)))

    for (const r of results) {
      expect([201, 409]).toContain(r.status)
      if (r.status === 409) expect(r.body.message).toBe('BID_TOO_LOW')
    }
    const accepted = results.filter((r) => r.status === 201).map((r) => r.body.bid.amount)
    const lot = (await call('GET', `/auctions/${auctionId}`)).body
    expect(lot.currentPrice).toBe(1000 + 29 * 100) // найвища ставка завжди приймається
    // id лідера публічно не віддається: лідерство бачить лише сам лідер
    expect(lot).not.toHaveProperty('currentBidderId')
    expect((await call('GET', `/auctions/${auctionId}`, { token: bidders[29].token })).body.isLeader).toBe(true)
    expect((await call('GET', `/auctions/${auctionId}`, { token: bidders[0].token })).body.isLeader).toBe(false)
    expect(lot.isLeader).toBe(false)

    // у БД рівно прийняті ставки, без дублів сум
    expect(await savedBids(auctionId)).toEqual(accepted.sort((a, b) => a - b))

    const reserved = await Promise.all(bidders.map((u) => money(u.id).then((m) => m.reserved)))
    expect(reserved.reduce((a, b) => a + b, 0)).toBe(lot.currentPrice)
    expect(reserved[29]).toBe(lot.currentPrice)
  })

  it('20 однакових ставок одночасно: приймається рівно одна', async () => {
    const seller = await register()
    const bidders = await Promise.all(Array.from({ length: 20 }, () => register()))
    const auctionId = await createAuction(seller)

    const results = await Promise.all(bidders.map((u) => bid(u, auctionId, 5000)))

    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    expect(results.filter((r) => r.status === 409 && r.body.message === 'BID_TOO_LOW')).toHaveLength(19)
    expect(await savedBids(auctionId)).toEqual([5000])
    const reserved = await Promise.all(bidders.map((u) => money(u.id).then((m) => m.reserved)))
    expect(reserved.reduce((a, b) => a + b, 0)).toBe(5000)
  })

  it('10 повторів з одним Idempotency-Key одночасно: одна ставка, одна відповідь для всіх', async () => {
    const seller = await register()
    const bidder = await register()
    const auctionId = await createAuction(seller)
    const key = randomUUID()

    const results = await Promise.all(Array.from({ length: 10 }, () => bid(bidder, auctionId, 1500, key)))

    expect(results.map((r) => r.status)).toEqual(Array(10).fill(201))
    expect(new Set(results.map((r) => r.body.bid.id)).size).toBe(1)
    expect(await savedBids(auctionId)).toEqual([1500])
    expect((await money(bidder.id)).reserved).toBe(1500) // резерв списано один раз
  })

  it('один користувач не може перевитратити баланс ставками на різні лоти одночасно', async () => {
    const seller = await register()
    const bidder = await register() // демо-баланс 1 000 000 коп.
    const auctions = await Promise.all(Array.from({ length: 5 }, () => createAuction(seller)))

    const results = await Promise.all(auctions.map((id) => bid(bidder, id, 400_000)))

    expect(results.filter((r) => r.status === 201)).toHaveLength(2) // 2 × 400 000 ≤ 1 000 000 < 3 × 400 000
    expect(results.filter((r) => r.status === 422 && r.body.message === 'INSUFFICIENT_FUNDS')).toHaveLength(3)
    const m = await money(bidder.id)
    expect(m.reserved).toBe(800_000)
    expect(m.reserved).toBeLessThanOrEqual(m.balance)
  })

  it('список: активні раніше за завершені, завершені від найновіших, пагінація без повторів', async () => {
    const seller = await register()
    const [older, newer, active] = await Promise.all([
      createAuction(seller),
      createAuction(seller),
      createAuction(seller)
    ])
    await db.query(`UPDATE auctions SET ends_at = now() - interval '2 hours' WHERE id = $1`, [older])
    await db.query(`UPDATE auctions SET ends_at = now() - interval '1 second' WHERE id = $1`, [newer])
    await finalizer.finalizeDue()

    const all = (await call('GET', '/auctions?take=100')).body.items.map((a) => a.id)
    expect(all.indexOf(active)).toBeLessThan(all.indexOf(newer)) // активні перед завершеними
    expect(all.indexOf(newer)).toBeLessThan(all.indexOf(older)) // завершені: найновіші першими

    const ended = (await call('GET', '/auctions?status=ended&take=100')).body.items
    expect(ended.every((a) => a.status === 'ended')).toBe(true)

    const pageOne = (await call('GET', '/auctions?take=2&skip=0')).body.items
    const pageTwo = (await call('GET', '/auctions?take=2&skip=2')).body.items
    expect(new Set([...pageOne, ...pageTwo].map((a) => a.id)).size).toBe(pageOne.length + pageTwo.length)
  })

  /** Лот із двома ставками (2000 і 3000), завершений через паралельні завершувачі */
  async function endedAuction() {
    const seller = await register()
    const loser = await register()
    const winner = await register()
    const auctionId = await createAuction(seller)
    expect((await bid(loser, auctionId, 2000)).status).toBe(201)
    expect((await bid(winner, auctionId, 3000)).status).toBe(201)
    await db.query(`UPDATE auctions SET ends_at = now() - interval '1 second' WHERE id = $1`, [auctionId])
    await Promise.all([finalizer.finalizeDue(), finalizer.finalizeDue(), finalizer.finalizeDue()])
    return { seller, loser, winner, auctionId }
  }

  const getHandover = (user: Account, id: string) => call('GET', `/auctions/${id}/handover`, { token: user.token })
  const confirm = (user: Account, id: string, code: string) =>
    call('POST', `/auctions/${id}/handover/confirm`, { token: user.token, body: { code } })
  const wrongCode = (real: string) => (real === '000000' ? '111111' : '000000')

  it('завершення: кошти переможця утримуються (ескроу), продавець ще нічого не отримав', async () => {
    const { seller, loser, winner, auctionId } = await endedAuction()

    const lot = (await call('GET', `/auctions/${auctionId}`)).body
    expect(lot.status).toBe('ended')
    expect(lot.fulfillment).toBe('pending')
    expect(await money(seller.id)).toEqual({ balance: seller.balance, reserved: 0 })
    expect(await money(winner.id)).toEqual({ balance: winner.balance, reserved: 3000 }) // гроші заблоковані, не списані
    expect(await money(loser.id)).toEqual({ balance: loser.balance, reserved: 0 })

    const late = await bid(loser, auctionId, 9000)
    expect(late.status).toBe(409)
    expect(late.body.message).toBe('AUCTION_NOT_ACTIVE')
  })

  it('код бачить лише переможець; оператор бачить спроби, продавець статус; сторонні та API нічого', async () => {
    const { seller, loser, winner, auctionId } = await endedAuction()

    const asWinner = await getHandover(winner, auctionId)
    expect(asWinner.status).toBe(200)
    expect(asWinner.body.role).toBe('winner')
    expect(asWinner.body.code).toMatch(/^\d{6}$/)
    // код стабільний, його можна перечитати
    expect((await getHandover(winner, auctionId)).body.code).toBe(asWinner.body.code)

    // строк зберігання: 10 діб від кінця аукціону
    const lot = (await call('GET', `/auctions/${auctionId}`)).body
    expect(new Date(lot.pickupDeadline).getTime() - new Date(lot.endsAt).getTime()).toBe(10 * 24 * 3600_000)

    const asSeller = await getHandover(seller, auctionId)
    expect(asSeller.body).toEqual({ role: 'seller', fulfillment: 'pending', pickupDeadline: lot.pickupDeadline })
    const asOperator = await getHandover(operator, auctionId)
    expect(asOperator.body).toEqual({
      role: 'operator',
      fulfillment: 'pending',
      pickupDeadline: lot.pickupDeadline,
      attemptsLeft: 5
    })

    const asLoser = await getHandover(loser, auctionId)
    expect(asLoser.status).toBe(403)
    expect(asLoser.body.message).toBe('NOT_PARTICIPANT')
    expect((await call('GET', `/auctions/${auctionId}/handover`)).status).toBe(401)

    // у публічних відповідях немає ні коду, ні лічильника спроб
    const publicLot = JSON.stringify((await call('GET', `/auctions/${auctionId}`)).body)
    expect(publicLot).not.toContain(asWinner.body.code)
    expect(publicLot).not.toContain('handoverAttempts')
    expect(JSON.stringify((await call('GET', '/auctions?take=100')).body)).not.toContain('handoverAttempts')
  })

  it('підтвердження: хибний код не платить, правильний платить рівно один раз при паралельних запитах', async () => {
    const { seller, loser, winner, auctionId } = await endedAuction()
    const { code } = (await getHandover(winner, auctionId)).body

    const wrong = await confirm(operator, auctionId, wrongCode(code))
    expect(wrong.status).toBe(422)
    expect(wrong.body).toMatchObject({ message: 'WRONG_CODE', attemptsLeft: 4 })
    // видає лише оператор: ні переможець, ні продавець, ні сторонній
    for (const who of [winner, seller, loser]) {
      const r = await confirm(who, auctionId, code)
      expect(r.status).toBe(403)
      expect(r.body.message).toBe('NOT_OPERATOR')
    }
    expect(await money(seller.id)).toEqual({ balance: seller.balance, reserved: 0 })

    const results = await Promise.all(Array.from({ length: 5 }, () => confirm(operator, auctionId, code)))
    expect(results.map((r) => r.status)).toEqual(Array(5).fill(200))

    expect(await money(seller.id)).toEqual({ balance: seller.balance + 3000, reserved: 0 })
    expect(await money(winner.id)).toEqual({ balance: winner.balance - 3000, reserved: 0 })
    expect(await money(loser.id)).toEqual({ balance: loser.balance, reserved: 0 })
    expect((await call('GET', `/auctions/${auctionId}`)).body.fulfillment).toBe('delivered')

    // повтор після успіху ідемпотентний, а код більше не показується
    expect((await confirm(operator, auctionId, code)).status).toBe(200)
    expect(await money(seller.id)).toEqual({ balance: seller.balance + 3000, reserved: 0 })
    expect((await getHandover(winner, auctionId)).body.code).toBeNull()
  })

  it('після 5 хибних кодів підтвердження блокується навіть із правильним кодом', async () => {
    const { seller, winner, auctionId } = await endedAuction()
    const { code } = (await getHandover(winner, auctionId)).body

    for (let left = 4; left >= 0; left--) {
      const r = await confirm(operator, auctionId, wrongCode(code))
      expect(r.status).toBe(422)
      expect(r.body.attemptsLeft).toBe(left)
    }
    const locked = await confirm(operator, auctionId, code)
    expect(locked.status).toBe(423)
    expect(locked.body.message).toBe('HANDOVER_LOCKED')
    expect(await money(seller.id)).toEqual({ balance: seller.balance, reserved: 0 })
    expect((await getHandover(operator, auctionId)).body.attemptsLeft).toBe(0)
  })

  it('код має бути рівно з 6 цифр', async () => {
    const { auctionId } = await endedAuction()
    expect((await confirm(operator, auctionId, '12345')).status).toBe(400)
    expect((await confirm(operator, auctionId, 'abcdef')).status).toBe(400)
  })

  it('SSE: потік завершеного лота живе до видачі, потім отримує delivered і закривається', async () => {
    const { winner, auctionId } = await endedAuction()
    const events: { type?: string; data: Record<string, unknown> }[] = []
    let completed = false
    const stream = await app.get(AuctionService).stream(auctionId)
    const subscription = stream.subscribe({
      next: (e) => events.push(e as (typeof events)[number]),
      complete: () => (completed = true)
    })

    await new Promise((r) => setTimeout(r, 100))
    expect(events.map((e) => e.type)).toEqual(['snapshot'])
    expect(events[0].data.fulfillment).toBe('pending')
    expect(completed).toBe(false) // раніше потік закривався одразу після snapshot

    const code = (await getHandover(winner, auctionId)).body.code
    await confirm(operator, auctionId, code)
    await confirm(operator, auctionId, code) // повтор подію не шле
    await new Promise((r) => setTimeout(r, 100))
    expect(events.map((e) => e.type)).toEqual(['snapshot', 'delivered'])
    expect(completed).toBe(true)
    subscription.unsubscribe()
  })

  it('не забрали за строк зберігання: лот стає власністю площадки, оплата не повертається', async () => {
    const { seller, loser, winner, auctionId } = await endedAuction()
    const { code } = (await getHandover(winner, auctionId)).body
    const events: string[] = []
    let completed = false
    const stream = await app.get(AuctionService).stream(auctionId)
    const subscription = stream.subscribe({
      next: (e) => events.push(String(e.type)),
      complete: () => (completed = true)
    })

    // строк минув, але завершувач ще не відпрацював: видача вже неможлива
    await db.query(`UPDATE auctions SET pickup_deadline = now() - interval '1 second' WHERE id = $1`, [auctionId])
    const late = await confirm(operator, auctionId, code)
    expect(late.status).toBe(409)
    expect(late.body.message).toBe('PICKUP_EXPIRED')
    expect(await money(seller.id)).toEqual({ balance: seller.balance, reserved: 0 })

    // кілька завершувачів паралельно: розрахунок рівно один раз
    await Promise.all([finalizer.forfeitExpired(), finalizer.forfeitExpired(), finalizer.forfeitExpired()])
    await new Promise((r) => setTimeout(r, 100))

    expect((await call('GET', `/auctions/${auctionId}`)).body.fulfillment).toBe('forfeited')
    expect(await money(winner.id)).toEqual({ balance: winner.balance - 3000, reserved: 0 }) // оплата не повернена
    expect(await money(seller.id)).toEqual({ balance: seller.balance + 3000, reserved: 0 })
    expect(await money(loser.id)).toEqual({ balance: loser.balance, reserved: 0 })
    expect((await getHandover(winner, auctionId)).body).toMatchObject({ fulfillment: 'forfeited', code: null })
    expect((await confirm(operator, auctionId, code)).body.message).toBe('PICKUP_EXPIRED') // і після фіксації

    expect(events).toEqual(['snapshot', 'forfeited'])
    expect(completed).toBe(true)
    subscription.unsubscribe()
  })

  describe('анонімна участь за окрему плату', () => {
    const FEE = 5000

    it("плата за анонімність раз на лот і не повертається; ім'я та id приховані, `own` лише власнику", async () => {
      const seller = await register()
      const anon = await register()
      const open = await register()
      const auctionId = await createAuction(seller)
      expect((await call('GET', `/auctions/${auctionId}`)).body.anonymityFee).toBe(FEE)

      const first = await call('POST', `/auctions/${auctionId}/bids`, {
        token: anon.token,
        key: randomUUID(),
        body: { amount: 1000, anonymous: true }
      })
      expect(first.status).toBe(201)
      expect(first.body.bid).toMatchObject({ anonymous: true, anonymityFee: FEE })
      expect(await money(anon.id)).toEqual({ balance: anon.balance - FEE, reserved: 1000 })

      expect((await bid(open, auctionId, 1100)).status).toBe(201) // анонім перебитий
      // друга ставка анонімна автоматично і безкоштовна: розкритись випадково не можна
      const second = await bid(anon, auctionId, 1200)
      expect(second.body.bid).toMatchObject({ anonymous: true, anonymityFee: 0 })
      expect(await money(anon.id)).toEqual({ balance: anon.balance - FEE, reserved: 1200 })

      const publicBids = (await call('GET', `/auctions/${auctionId}/bids`)).body.items
      expect(publicBids.map((b: { bidderName: string | null }) => b.bidderName)).toEqual([
        null,
        expect.any(String),
        null
      ])
      expect(publicBids.every((b: { own: boolean }) => !b.own)).toBe(true)
      expect(publicBids[1]).toMatchObject({ anonymous: false, bidderName: expect.stringContaining('User') })
      const own = (await call('GET', `/auctions/${auctionId}/bids`, { token: anon.token })).body.items
      expect(own.map((b: { own: boolean }) => b.own)).toEqual([true, false, true])

      // у жодній публічній відповіді немає id анонімного учасника
      const everything = JSON.stringify([
        (await call('GET', `/auctions/${auctionId}`)).body,
        (await call('GET', `/auctions/${auctionId}/bids`)).body,
        (await call('GET', '/auctions?take=100')).body
      ])
      expect(everything).not.toContain(anon.id)
      expect(everything).not.toContain('bidderId')
      expect(everything).not.toContain('currentBidderId')
    })

    it('без коштів на плату анонімність не продається, а ставка не проходить', async () => {
      const seller = await register()
      const buyer = await register()
      const auctionId = await createAuction(seller)
      await db.query(`UPDATE users SET balance = $1 WHERE id = $2`, [1000 + FEE - 1, buyer.id])

      const r = await call('POST', `/auctions/${auctionId}/bids`, {
        token: buyer.token,
        key: randomUUID(),
        body: { amount: 1000, anonymous: true }
      })
      expect(r.status).toBe(422)
      expect(r.body.message).toBe('INSUFFICIENT_FUNDS')
      expect(await money(buyer.id)).toEqual({ balance: 1000 + FEE - 1, reserved: 0 }) // нічого не списано

      expect((await bid(buyer, auctionId, 1000)).status).toBe(201) // відкрита ставка проходить без плати
      expect(await money(buyer.id)).toEqual({ balance: 1000 + FEE - 1, reserved: 1000 })
    })

    it('паралельні анонімні ставки одного користувача платять за анонімність рівно один раз', async () => {
      const seller = await register()
      const buyer = await register()
      const auctionId = await createAuction(seller)

      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          call('POST', `/auctions/${auctionId}/bids`, {
            token: buyer.token,
            key: randomUUID(),
            body: { amount: 1000 + i * 100, anonymous: true }
          })
        )
      )
      expect(results.every((r) => r.status === 201 || r.status === 409)).toBe(true)
      const fees = (
        await db.query(`SELECT SUM(anonymity_fee)::int AS fee FROM bids WHERE auction_id = $1`, [auctionId])
      )[0]
      expect(fees.fee).toBe(FEE)
      const lot = (await call('GET', `/auctions/${auctionId}`)).body
      expect(await money(buyer.id)).toEqual({ balance: buyer.balance - FEE, reserved: lot.currentPrice })
    })

    it('повтор анонімної ставки з тим самим ключем не списує плату вдруге', async () => {
      const seller = await register()
      const buyer = await register()
      const auctionId = await createAuction(seller)
      const key = randomUUID()
      const send = () =>
        call('POST', `/auctions/${auctionId}/bids`, {
          token: buyer.token,
          key,
          body: { amount: 1000, anonymous: true }
        })
      const [a, b, c] = await Promise.all([send(), send(), send()])
      expect([a.status, b.status, c.status]).toEqual([201, 201, 201])
      expect([a, b, c].every((r) => r.body.bid.anonymityFee === FEE)).toBe(true) // усім та сама відповідь
      expect(await money(buyer.id)).toEqual({ balance: buyer.balance - FEE, reserved: 1000 })
    })
  })
})
