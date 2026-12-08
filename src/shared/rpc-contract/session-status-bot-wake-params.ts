import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { SessionStatusBotWakeSettingsSchema } from '../session-status-bot-wake/bot-wake-settings'

export const SessionStatusBotWakeSetParams = lazyZodSchema(() =>
  SessionStatusBotWakeSettingsSchema.partial()
)
