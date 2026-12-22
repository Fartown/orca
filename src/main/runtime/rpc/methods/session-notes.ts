import { join } from 'node:path'
import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { SessionNotesRequest } from '../../../../shared/session-notes/contract'
import { resolveAgentConversation } from '../../agent-conversations/agent-conversation-address'
import { defineMethod } from '../core'
import { runSessionNotes } from '../../../session-notes/session-notes'

export const SESSION_NOTE_METHODS = [
  defineMethod({
    name: 'sessionNotes.run',
    permission: 'workspace',
    share: 'not-shared',
    params: SessionNotesRequest,
    handler: async (request, { runtime }) => {
      const { orcaSessionId } = await resolveAgentConversation(runtime, request.sessionId)
      const directory = join(getAppEnvironment().getPath('userData'), 'session-notes')
      const result = await runSessionNotes(directory, { ...request, sessionId: orcaSessionId })
      if (request.op !== 'list' && request.op !== 'get') {
        runtime.notifySessionNotesChanged(orcaSessionId)
      }
      return result
    }
  })
]
