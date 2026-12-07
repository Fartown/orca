import { describe, expect, it } from 'vitest'
import { BotWakeDelivery } from './bot-wake-delivery'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

type Sent = { at: number; botId: string; notices: readonly string[] }

function harness(
  options: {
    quietUntil?: number
    gone?: Set<string>
    failing?: () => boolean
    sentBefore?: number[]
  } = {}
) {
  let now = 0
  let timers: { at: number; run: () => void; cancelled: boolean }[] = []
  const sent: Sent[] = []
  const saved: number[][] = []
  const delivery = new BotWakeDelivery<string>({
    now: () => now,
    setTimer: (run, delayMs) => {
      const timer = { at: now + delayMs, run, cancelled: false }
      timers.push(timer)
      return { cancel: () => (timer.cancelled = true) }
    },
    quietRemainingMs: (at) => Math.max(0, (options.quietUntil ?? 0) - at),
    // A notice is `session` or `session@stay`: one session keeps one held notice.
    keyOf: (notice) => notice.split('@')[0] ?? notice,
    stillCurrent: async (notices) => notices.filter((notice) => !options.gone?.has(notice)),
    send: async (botId, notices) => {
      if (options.failing?.()) {
        return false
      }
      sent.push({ at: now, botId, notices })
      return true
    },
    sentBefore: () => options.sentBefore ?? [],
    sentChanged: (_botId, sentAt) => saved.push([...sentAt])
  })
  const settle = async (): Promise<void> => {
    for (let turn = 0; turn < 10; turn++) {
      await Promise.resolve()
    }
  }
  const advanceTo = async (target: number): Promise<void> => {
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
      await settle()
    }
    now = target
  }
  return { delivery, sent, saved, advanceTo }
}

describe('bot wake delivery', () => {
  it('keeps every bot within its hourly cap and loses no session to it', async () => {
    const { delivery, sent, advanceTo } = harness()
    const added: string[] = []
    // One stop every five minutes for four hours: twelve an hour against a cap of six.
    for (let index = 0; index < 48; index++) {
      await advanceTo(index * 5 * MINUTE)
      for (const botId of ['bot-a', 'bot-b']) {
        const notice = `${botId}/session-${index}`
        added.push(notice)
        delivery.add(botId, notice)
      }
    }
    await advanceTo(8 * HOUR)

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

  it('merges stops that mature within the merge window into one message', async () => {
    const { delivery, sent, advanceTo } = harness()
    delivery.add('bot-a', 'one')
    await advanceTo(20_000)
    delivery.add('bot-a', 'two')
    await advanceTo(HOUR)
    expect(sent).toEqual([{ at: 30_000, botId: 'bot-a', notices: ['one', 'two'] }])
  })

  it('sends after quiet hours only what is still true, once per session', async () => {
    const gone = new Set(['session-2@first'])
    const { delivery, sent, advanceTo } = harness({ quietUntil: 8 * HOUR, gone })
    await advanceTo(1 * HOUR)
    delivery.add('bot-a', 'session-1@first')
    await advanceTo(2 * HOUR)
    delivery.add('bot-a', 'session-2@first')
    await advanceTo(3 * HOUR)
    // The same session stopped again while held: its later stay replaces the earlier one.
    delivery.add('bot-a', 'session-1@second')
    await advanceTo(8 * HOUR - 1)
    expect(sent).toEqual([])
    await advanceTo(24 * HOUR)
    expect(sent).toEqual([{ at: 8 * HOUR, botId: 'bot-a', notices: ['session-1@second'] }])
  })

  it('counts only delivered messages against the cap, across a restart too', async () => {
    let failing = true
    const first = harness({ failing: () => failing })
    for (let index = 0; index < 8; index++) {
      await first.advanceTo(index * MINUTE)
      first.delivery.add('bot-a', `lost-${index}`)
    }
    await first.advanceTo(10 * MINUTE)
    expect(first.saved).toEqual([])
    failing = false
    first.delivery.add('bot-a', 'kept')
    await first.advanceTo(11 * MINUTE)
    // Eight failed sends used none of the six an hour.
    expect(first.sent.map((message) => message.notices)).toEqual([['kept']])

    // Six delivered in the last hour, read back after a restart: the seventh waits for the window.
    const restarted = harness({ sentBefore: [1, 2, 3, 4, 5, 6].map((minute) => minute * MINUTE) })
    await restarted.advanceTo(30 * MINUTE)
    restarted.delivery.add('bot-a', 'after-restart')
    await restarted.advanceTo(HOUR)
    expect(restarted.sent).toEqual([])
    await restarted.advanceTo(2 * HOUR)
    expect(restarted.sent).toEqual([
      { at: HOUR + MINUTE, botId: 'bot-a', notices: ['after-restart'] }
    ])
  })
})
