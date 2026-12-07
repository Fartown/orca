import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const SESSION_STATUS_BOT_WAKE_HANDLER_GROUP: HandlerGroup = {
  name: 'session-status-bot-wake',
  keys: [
    'session-status-bot-wake status',
    'session-status-bot-wake enable',
    'session-status-bot-wake disable'
  ],
  load: async () =>
    (await import('./bot-wake-cli-handlers.js')).SESSION_STATUS_BOT_WAKE_CLI_HANDLERS
}
