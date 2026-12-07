import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const SESSION_STOP_KINDS = ['needs-input', 'turn-finished', 'errored'] as const

/** Why a session stopped: it asks for input, its turn finished, or its turn failed. */
export type SessionStopKind = (typeof SESSION_STOP_KINDS)[number]

export const BOT_WAKE_MIN_DELAY_SECONDS = 5
export const BOT_WAKE_MAX_DELAY_SECONDS = 24 * 60 * 60

const delaySeconds = () => z.int().min(BOT_WAKE_MIN_DELAY_SECONDS).max(BOT_WAKE_MAX_DELAY_SECONDS)

const clockTime = () => z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

const quietHoursSchema = lazyZodSchema(() =>
  z.object({ enabled: z.boolean(), start: clockTime(), end: clockTime() })
)

export const SessionStatusBotWakeSettingsSchema = lazyZodSchema(() =>
  z.object({
    enabled: z.boolean(),
    botId: z.string().min(1).max(200).nullable(),
    triggers: z.array(z.enum(SESSION_STOP_KINDS)).max(SESSION_STOP_KINDS.length),
    /** Unread wait before telling the bot about a session that needs input or failed. */
    attentionDelaySeconds: delaySeconds(),
    /** Unread wait before telling the bot about a finished turn. */
    finishedDelaySeconds: delaySeconds(),
    quietHours: quietHoursSchema
  })
)

export type SessionStatusBotWakeSettings = z.infer<typeof SessionStatusBotWakeSettingsSchema>

export type BotWakeQuietHours = SessionStatusBotWakeSettings['quietHours']

export const DEFAULT_SESSION_STATUS_BOT_WAKE_SETTINGS: SessionStatusBotWakeSettings = {
  enabled: false,
  botId: null,
  triggers: [...SESSION_STOP_KINDS],
  attentionDelaySeconds: 3 * 60,
  finishedDelaySeconds: 10 * 60,
  quietHours: { enabled: true, start: '22:00', end: '08:00' }
}

/** A change to the saved settings; `botName` picks the bot by its name on that runtime. */
export type SessionStatusBotWakeSetInput = Partial<SessionStatusBotWakeSettings> & {
  botName?: string
}

/** `bots`: those of the runtime that keeps these settings. `watching`: it follows sessions now. */
export const SessionStatusBotWakeViewSchema = lazyZodSchema(() =>
  z.object({
    settings: SessionStatusBotWakeSettingsSchema,
    bots: z.array(z.object({ id: z.string(), name: z.string() })),
    watching: z.boolean()
  })
)

export type SessionStatusBotWakeView = z.infer<typeof SessionStatusBotWakeViewSchema>

export function sessionStopDelayMs(
  settings: Pick<SessionStatusBotWakeSettings, 'attentionDelaySeconds' | 'finishedDelaySeconds'>,
  kind: SessionStopKind
): number {
  return (
    (kind === 'turn-finished' ? settings.finishedDelaySeconds : settings.attentionDelaySeconds) *
    1000
  )
}

function minutesOf(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number)
  return (hours ?? 0) * 60 + (minutes ?? 0)
}

/** Milliseconds until quiet hours end, or 0 outside them. `minuteOfDay` is the runtime's local clock. */
export function quietHoursRemainingMs(
  quietHours: BotWakeQuietHours,
  minuteOfDay: number,
  msIntoMinute = 0
): number {
  if (!quietHours.enabled) {
    return 0
  }
  const start = minutesOf(quietHours.start)
  const end = minutesOf(quietHours.end)
  if (start === end) {
    return 0
  }
  const inside =
    start < end
      ? minuteOfDay >= start && minuteOfDay < end
      : minuteOfDay >= start || minuteOfDay < end
  if (!inside) {
    return 0
  }
  const minutesLeft = (end - minuteOfDay + 24 * 60) % (24 * 60)
  return minutesLeft * 60_000 - msIntoMinute
}
