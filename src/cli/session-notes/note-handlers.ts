import { readCallerPaneKey } from '../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import { hasStructuredSessionMarker } from '../../shared/agent-launch/environment/structured-session-marker'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../shared/agent-session/identity/orca-session-address-prefix'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { SessionNotesRequest, type SessionNotesResult } from '../../shared/session-notes/contract'
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import type { RuntimeTerminalListResultWithoutPreview } from '../../shared/terminal/runtime/runtime-terminal-contracts'
import { isTerminalLeafId, makePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import { getPresentNonBlankStringFlag, getRequiredStringFlag } from '../arguments/flags'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { isLaunchedByAnotherRuntime } from '../runtime/connection/runtime-source-fence'
import { RuntimeClientError } from '../runtime/connection/types'

async function callerSessionId(client: HandlerContext['client']): Promise<string | null> {
  if (client.isRemote || isLaunchedByAnotherRuntime(process.env, client.userDataPath)) {
    return null
  }
  const sessionId = readInjectedAgentSessionId()
  if (sessionId || hasStructuredSessionMarker()) {
    return sessionId ? ORCA_SESSION_ADDRESS_PREFIX + sessionId : null
  }

  let paneKey = readCallerPaneKey(process.env)
  let worktreeId = process.env.ORCA_WORKTREE_ID || process.env.ORCA_WORKSPACE_ID
  const handle = process.env.ORCA_TERMINAL_HANDLE
  if ((!paneKey || !worktreeId) && handle) {
    const { result } = await client.call<RuntimeTerminalListResultWithoutPreview>('terminal.list', {
      handles: [handle],
      includePreview: false,
      includeVisualLayouts: false
    })
    const row = result.terminals.find((terminal) => terminal.handle === handle)
    if (
      !row ||
      row.orphaned ||
      !row.tabId ||
      row.tabId.includes(':') ||
      !isTerminalLeafId(row.leafId)
    ) {
      return null
    }
    paneKey = makePaneKey(row.tabId, row.leafId)
    worktreeId = row.worktreeId
  }
  if (!paneKey || !worktreeId) {
    return null
  }
  const { result } = await client.call<{ orcaSessionId: string | null }>('terminal.agentId', {
    paneKey,
    worktreeId
  })
  return result.orcaSessionId
}

function note(op: SessionNotesRequest['op']): CommandHandler {
  return async ({ flags, client, json }) => {
    const id = op === 'add' || op === 'list' ? undefined : getRequiredStringFlag(flags, 'id')
    const text = op === 'add' || op === 'update' ? getRequiredStringFlag(flags, 'text') : undefined
    const sessionId =
      getPresentNonBlankStringFlag(flags, 'session') ?? (await callerSessionId(client))
    if (!sessionId) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Could not identify the calling session on this host. Pass --session <id> from `orca agent list` on the same host.'
      )
    }
    const request = SessionNotesRequest.safeParse({ sessionId, op, id, text })
    if (!request.success) {
      const [issue] = request.error.issues
      throw new RuntimeClientError(
        'invalid_argument',
        `Invalid ${issue.path.join('.')}. ${issue.message}`
      )
    }
    const response = await client.call<SessionNotesResult>('sessionNotes.run', request.data)
    printResult(response, json, ({ notes }) => {
      if (op === 'delete') {
        return `Deleted note ${escapeTerminalControlCharacters(notes[0].id, true)}.`
      }
      return (
        notes
          .map(
            (note) =>
              `${escapeTerminalControlCharacters(note.id, true)}  ${escapeTerminalControlCharacters(note.text)}`
          )
          .join('\n') || 'No notes in this session.'
      )
    })
  }
}

export const SESSION_NOTE_HANDLERS = {
  'note add': note('add'),
  'note list': note('list'),
  'note get': note('get'),
  'note update': note('update'),
  'note delete': note('delete')
}
