import { join } from 'node:path'
import { isOrcaSessionId } from '../../../../shared/agent-session/identity/orca-session-address'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../../../shared/agent-session/identity/orca-session-address-prefix'
import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { SessionNotesRequest } from '../../../../shared/session-notes/contract'
import { isTerminalHandle } from '../../../../shared/terminal/terminal-handle-prefix'
import { agentHookServer } from '../../../agent-hooks/server/agent-hook-server'
import { runSessionNotes } from '../../../session-notes/session-notes'
import { resolveAgentConversation } from '../../agent-conversations/agent-conversation-address'
import { nativeIdKeys } from '../../agent-session/records/agent-session-conversation-key-index'
import { createChatOrcaSessionIdResolver } from '../../orchestration/addressing/session-lineage/canonical-orca-session-id'
import { conversationRecordReader } from '../../orchestration/addressing/session-lineage/structured-session-lineage'
import { defineMethod, type RpcContext } from '../core'

async function resolveNoteSessionId(runtime: RpcContext['runtime'], request: SessionNotesRequest) {
  const { sessionId, op } = request
  const read = op === 'list' || op === 'get'
  if (read && !sessionId.startsWith(ORCA_SESSION_ADDRESS_PREFIX) && !isTerminalHandle(sessionId)) {
    const [store, terminalIds] = await Promise.all([
      runtime.openAgentSessionRecordStore().catch(() => null),
      agentHookServer.terminalAgentIdsOfProviderSession(sessionId)
    ])
    if (!store || !Array.isArray(terminalIds)) {
      throw new Error('Cannot verify this conversation ID. Use Copy Orca Session ID instead.')
    }
    const chatIds = store.conversationIdsKeyedBy(nativeIdKeys, sessionId)
    if (terminalIds.length || chatIds.length) {
      const root = createChatOrcaSessionIdResolver(conversationRecordReader(store))
      const matches = new Set([...terminalIds, ...chatIds.map(root)])
      // Bare UUIDs can also be Orca IDs. A collision requires an explicit Orca address.
      if (
        matches.size !== 1 ||
        store.getConversation(sessionId) ||
        (isOrcaSessionId(sessionId) &&
          (await agentHookServer.isTerminalAgentId(sessionId)) !== false)
      ) {
        throw new Error('Cannot identify a unique conversation. Use Copy Orca Session ID instead.')
      }
      return [...matches][0]
    }
  }
  return (await resolveAgentConversation(runtime, sessionId)).orcaSessionId
}

export const SESSION_NOTE_METHODS = [
  defineMethod({
    name: 'sessionNotes.run',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: SessionNotesRequest,
    handler: async (request, { runtime }) => {
      const orcaSessionId = await resolveNoteSessionId(runtime, request)
      const directory = join(getAppEnvironment().getPath('userData'), 'session-notes')
      const result = await runSessionNotes(directory, { ...request, sessionId: orcaSessionId })
      if (request.op !== 'list' && request.op !== 'get') {
        runtime.notifySessionNotesChanged(orcaSessionId)
      }
      return result
    }
  })
]
