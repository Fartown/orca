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
  /** One notice per session: a later stop of the same session replaces the held one. */
  keyOf: (notice: Notice) => string
  /** Of notices held past their merge window, those still true now (stopped, unread, host in contact). */
  stillCurrent: (notices: readonly Notice[]) => Promise<Notice[]>
  /** One message carrying every notice held for the bot; false when it was not delivered. */
  send: (botId: string, notices: readonly Notice[]) => Promise<boolean>
  /** Delivered-message times kept from before this start, so a restart does not reset the cap. */
  sentBefore?: (botId: string) => readonly number[]
  sentChanged?: (botId: string, sentAt: readonly number[]) => void
}

type BotOutbox<Notice> = {
  held: Map<string, Notice>
  sentAt: number[]
  timer: { cancel: () => void } | null
  /** The held notices waited out quiet hours or the cap, so they are checked again before sending. */
  deferred: boolean
  sending: boolean
}

export class BotWakeDelivery<Notice> {
  private readonly outboxes = new Map<string, BotOutbox<Notice>>()
  private disposed = false

  constructor(private readonly deps: BotWakeDeliveryDeps<Notice>) {}

  add(botId: string, notice: Notice): void {
    if (this.disposed) {
      return
    }
    let outbox = this.outboxes.get(botId)
    if (!outbox) {
      outbox = {
        held: new Map(),
        sentAt: [...(this.deps.sentBefore?.(botId) ?? [])],
        timer: null,
        deferred: false,
        sending: false
      }
      this.outboxes.set(botId, outbox)
    }
    const key = this.deps.keyOf(notice)
    outbox.held.delete(key)
    outbox.held.set(key, notice)
    if (!outbox.timer && !outbox.sending) {
      this.arm(botId, outbox, BOT_WAKE_MERGE_WINDOW_MS)
    }
  }

  dispose(): void {
    this.disposed = true
    for (const outbox of this.outboxes.values()) {
      outbox.timer?.cancel()
    }
    this.outboxes.clear()
  }

  private arm(botId: string, outbox: BotOutbox<Notice>, delayMs: number): void {
    outbox.timer = this.deps.setTimer(
      () => {
        // A failure here loses this batch only; the timer must never throw into the event loop.
        this.flush(botId, outbox).catch((error: unknown) =>
          console.warn('[session-status-bot-wake] a held notice could not be sent', error)
        )
      },
      Math.max(1, delayMs)
    )
  }

  private async flush(botId: string, outbox: BotOutbox<Notice>): Promise<void> {
    outbox.timer = null
    if (outbox.held.size === 0 || outbox.sending) {
      return
    }
    const now = this.deps.now()
    const quiet = this.deps.quietRemainingMs(now)
    if (quiet > 0) {
      outbox.deferred = true
      this.arm(botId, outbox, quiet)
      return
    }
    outbox.sentAt = outbox.sentAt.filter((at) => now - at < BOT_WAKE_RATE_WINDOW_MS)
    const oldest = outbox.sentAt[0]
    if (outbox.sentAt.length >= BOT_WAKE_RATE_LIMIT && oldest !== undefined) {
      outbox.deferred = true
      this.arm(botId, outbox, oldest + BOT_WAKE_RATE_WINDOW_MS - now)
      return
    }
    const held = [...outbox.held.values()]
    const { deferred } = outbox
    outbox.held = new Map()
    outbox.deferred = false
    outbox.sending = true
    try {
      const notices = deferred ? await this.deps.stillCurrent(held) : held
      if (this.disposed || notices.length === 0) {
        return
      }
      // Only a delivered message counts against the cap.
      if (await this.deps.send(botId, notices)) {
        outbox.sentAt.push(this.deps.now())
        this.deps.sentChanged?.(botId, outbox.sentAt)
      }
    } finally {
      outbox.sending = false
      if (!this.disposed && outbox.held.size > 0 && !outbox.timer) {
        this.arm(botId, outbox, BOT_WAKE_MERGE_WINDOW_MS)
      }
    }
  }
}
