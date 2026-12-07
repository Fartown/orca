// Turns matured stops into at most a few messages per bot: nearby stops merge into one, a bot's
// hourly cap and the quiet hours hold the rest for the next message. Single-shot timers only.

export const BOT_WAKE_MERGE_WINDOW_MS = 30_000
export const BOT_WAKE_RATE_WINDOW_MS = 60 * 60_000
export const BOT_WAKE_RATE_LIMIT = 6

export type BotWakeDeliveryDeps<Notice> = {
  now: () => number
  setTimer: (run: () => void, delayMs: number) => { cancel: () => void }
  /** Milliseconds until quiet hours end; 0 outside them. */
  quietRemainingMs: (now: number) => number
  /** One message carrying every notice held for the bot. */
  send: (botId: string, notices: readonly Notice[]) => void
}

type BotOutbox<Notice> = {
  held: Notice[]
  sentAt: number[]
  timer: { cancel: () => void } | null
}

export class BotWakeDelivery<Notice> {
  private readonly outboxes = new Map<string, BotOutbox<Notice>>()

  constructor(private readonly deps: BotWakeDeliveryDeps<Notice>) {}

  add(botId: string, notice: Notice): void {
    let outbox = this.outboxes.get(botId)
    if (!outbox) {
      outbox = { held: [], sentAt: [], timer: null }
      this.outboxes.set(botId, outbox)
    }
    outbox.held.push(notice)
    if (!outbox.timer) {
      this.arm(botId, outbox, BOT_WAKE_MERGE_WINDOW_MS)
    }
  }

  dispose(): void {
    for (const outbox of this.outboxes.values()) {
      outbox.timer?.cancel()
    }
    this.outboxes.clear()
  }

  private arm(botId: string, outbox: BotOutbox<Notice>, delayMs: number): void {
    outbox.timer = this.deps.setTimer(() => this.flush(botId, outbox), Math.max(1, delayMs))
  }

  private flush(botId: string, outbox: BotOutbox<Notice>): void {
    outbox.timer = null
    if (outbox.held.length === 0) {
      return
    }
    const now = this.deps.now()
    const quiet = this.deps.quietRemainingMs(now)
    if (quiet > 0) {
      this.arm(botId, outbox, quiet)
      return
    }
    outbox.sentAt = outbox.sentAt.filter((at) => now - at < BOT_WAKE_RATE_WINDOW_MS)
    const oldest = outbox.sentAt[0]
    if (outbox.sentAt.length >= BOT_WAKE_RATE_LIMIT && oldest !== undefined) {
      this.arm(botId, outbox, oldest + BOT_WAKE_RATE_WINDOW_MS - now)
      return
    }
    const notices = outbox.held
    outbox.held = []
    outbox.sentAt.push(now)
    this.deps.send(botId, notices)
  }
}
