import type { HandlerGroup } from '../dispatch/handler-group-manifest'

export const PROJECT_SESSIONS_HANDLER_GROUP: HandlerGroup = {
  name: 'cross-host-project-sessions',
  keys: ['project sessions', 'project sessions-collab list'],
  load: async () => (await import('./project-sessions-command.js')).PROJECT_SESSIONS_CLI_HANDLERS
}
