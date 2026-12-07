import { describe, expect, it } from 'vitest'
import { BotWakeDelivery } from './bot-wake-delivery'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

type Sent = { at: number; botId: string; notices: readonly string[] }

function harness(quietUntil = 0) {
  let now = 0
  let timers: { at: number; run: () => void; cancelled: boolean }[] = []
  const sent: Sent[] = []
  const delivery = new BotWakeDelivery<string>({
    now: () => now,
    setTimer: (run, delayMs) => {
      const timer = { at: now + delayMs, run, cancelled: false }
      timers.push(timer)
      return { cancel: () => (timer.cancelled = true) }
    },
    quietRemainingMs: (at) => Math.max(0, quietUntil - at),
    send: (botId, notices) => sent.push({ at: now, botId, notices })
  })
  const advanceTo = (target: number): void => {
    for (;;) {
      const due = timers
        .filter((timer) => !timer.cancelled && timer.at <= target)
        .sort((left, right) => left.at - right.at)[0]
      if (!due) {
        break
      }
      timers = timers.filter((timer) => timer !== due)
      now = due.at
      due.run()
    }
    now = target
  }
  return { delivery, sent, advanceTo }
}

describe('bot wake delivery', () => {
  it('keeps every bot within its hourly cap and loses no session to it', () => {
    const { delivery, sent, advanceTo } = harness()
    const added: string[] = []
    // One stop every five minutes for four hours: twelve an hour against a cap of six.
    for (let index = 0; index < 48; index++) {
      advanceTo(index * 5 * MINUTE)
      for (const botId of ['bot-a', 'bot-b']) {
        const notice = `${botId}/session-${index}`
        added.push(notice)
        delivery.add(botId, notice)
      }
    }
    advanceTo(8 * HOUR)

    for (const botId of ['bot-a', 'bot-b']) {
      const times = sent.filter((message) => message.botId === botId).map((message) => message.at)
      for (const end of times) {
        const inWindow = times.filter((at) => at > end - HOUR && at <= end)
        expect(inWindow.length).toBeLessThanOrEqual(6)
      }
    }
    // Held sessions ride in a later message: each one is told exactly once, to its own bot.
    expect(sent.flatMap((message) => message.notices).sort()).toEqual([...added].sort())
    expect(sent.every((m) => m.notices.every((notice) => notice.startsWith(m.botId)))).toBe(true)
    expect(sent.filter((message) => message.botId === 'bot-a').length).toBeLessThan(48)
  })

  it('merges stops that mature within the merge window into one message', () => {
    const { delivery, sent, advanceTo } = harness()
    delivery.add('bot-a', 'one')
    advanceTo(20_000)
    delivery.add('bot-a', 'two')
    advanceTo(HOUR)
    expect(sent).toEqual([{ at: 30_000, botId: 'bot-a', notices: ['one', 'two'] }])
  })

  it('holds stops through quiet hours and tells each exactly once when they end', () => {
    const { delivery, sent, advanceTo } = harness(8 * HOUR)
    for (const hour of [1, 2, 3]) {
      advanceTo(hour * HOUR)
      delivery.add('bot-a', `session-${hour}`)
    }
    advanceTo(8 * HOUR - 1)
    expect(sent).toEqual([])
    advanceTo(24 * HOUR)
    expect(sent).toEqual([
      { at: 8 * HOUR, botId: 'bot-a', notices: ['session-1', 'session-2', 'session-3'] }
    ])
  })
})
