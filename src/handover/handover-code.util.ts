import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Код видачі не зберігається ніде: він виводиться з секрету сервера, id лота та id переможця.
 * Тому витік бази коди не розкриває, а переможець може побачити код повторно.
 * 6 цифр можна підібрати лише перебором, від якого захищає ліміт спроб (див. handover.service.ts).
 */
export function handoverCode(secret: string, auctionId: string, winnerId: string): string {
  const digest = createHmac('sha256', secret).update(`${auctionId}:${winnerId}`).digest()
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0')
}

export function codesMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(actual)
  return a.length === b.length && timingSafeEqual(a, b)
}
