import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const SESSION_STATUS_BOT_WAKE_HANDLER_GROUP: HandlerGroup = {
  name: 'session-status-bot-wake',
  keys: ['session-status-bot-wake status'],
  load: async () =>
    (await import('./bot-wake-cli-handlers.js')).SESSION_STATUS_BOT_WAKE_CLI_HANDLERS
}
