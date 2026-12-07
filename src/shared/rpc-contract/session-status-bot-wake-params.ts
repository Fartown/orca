import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { SessionStatusBotWakeSettingsSchema } from '../session-status-bot-wake/bot-wake-settings'

export const SessionStatusBotWakeSetParams = lazyZodSchema(() =>
  SessionStatusBotWakeSettingsSchema.partial().extend({
    botName: z.string().trim().min(1).max(200).optional()
  })
)
