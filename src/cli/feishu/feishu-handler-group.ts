import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const FEISHU_HANDLER_GROUP: HandlerGroup = {
  name: 'feishu',
  keys: ['feishu pull', 'feishu push'],
  load: async () => (await import('./feishu-command-handlers.js')).FEISHU_COMMAND_HANDLERS
}
