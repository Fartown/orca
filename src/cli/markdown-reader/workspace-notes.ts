import { realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import type { NoteThreadChange } from '../../shared/markdown-reader/note-thread'
import { formatAgentTypeLabel } from '../../shared/agent-status/presentation/agent-type-label'
import type { AgentShowResult } from '../../shared/agent-conversations/agent-conversation-contracts'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../../shared/agent-session/identity/orca-session-address-prefix'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { relativePathInsideRoot } from '../../shared/file-access/cross-platform-path'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeTerminalListResultWithoutPreview } from '../../shared/terminal/runtime/runtime-terminal-contracts'
import { SHARE_NOTE_ID_PREFIX } from '../../shared/markdown-reader/share-note'
import { folderIdOfSelector } from '../../shared/workspace/identity/workspace-scope'
import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { getBrowserWorktreeSelector } from '../workspace-selection/workspace-selector'

type ChangedWorkspace = Partial<
  Record<'folderWorkspace' | 'worktree', { diffComments?: DiffComment[] } | null>
>

export type CurrentWorkspace = {
  selector: string
  path: string
  notes: DiffComment[]
  response: RuntimeRpcSuccess<unknown>
}

export async function readCurrentWorkspace(ctx: HandlerContext): Promise<CurrentWorkspace> {
  const selector = await getBrowserWorktreeSelector(new Map(), ctx.cwd, ctx.client, 'current')
  if (!selector) {
    throw new RuntimeClientError(
      'selector_not_found',
      'No Orca workspace contains the current directory. Run this in the workspace that holds the document.'
    )
  }
  const response = await ctx.client.call<{
    worktree: { path: string; diffComments?: DiffComment[] }
  }>('worktree.show', { worktree: selector })
  const { worktree } = response.result
  return {
    selector,
    path: worktree.path,
    notes: (worktree.diffComments ?? []).filter((note) => note.source === 'markdown'),
    response
  }
}

/** The workspace may be registered through a link (macOS `/tmp`) that the shell's directory resolves. */
export function pathInWorkspace(root: string, file: string): string | null {
  const direct = relativePathInsideRoot(root, file)
  if (direct) {
    return direct
  }
  try {
    return relativePathInsideRoot(
      realpathSync(root),
      join(realpathSync(dirname(file)), basename(file))
    )
  } catch {
    return null
  }
}

/** Finds a comment by its own ID, or by the ID its reader's comment has on the shared page. */
export function findWorkspaceNote(notes: readonly DiffComment[], id: string): DiffComment {
  const note =
    notes.find((one) => one.id === id) ?? notes.find((one) => one.id === SHARE_NOTE_ID_PREFIX + id)
  if (!note) {
    throw new RuntimeClientError(
      'invalid_argument',
      `No comment ${id} on a document in the current workspace. List them with \`orca file comments --json\`.`
    )
  }
  return note
}

/** Saves the steps where the workspace is kept, and answers with the note as that host now holds it. */
export async function changeWorkspaceNote(
  { client }: HandlerContext,
  selector: string,
  id: string,
  noteThreadChanges: NoteThreadChange[]
): Promise<RuntimeRpcSuccess<DiffComment | undefined>> {
  const folderWorkspaceId = folderIdOfSelector(selector)
  const response = folderWorkspaceId
    ? await client.call<ChangedWorkspace>('folderWorkspace.update', {
        folderWorkspaceId,
        updates: { noteThreadChanges }
      })
    : await client.call<ChangedWorkspace>('worktree.set', { worktree: selector, noteThreadChanges })
  const { folderWorkspace, worktree } = response.result
  const notes = (folderWorkspace ?? worktree)?.diffComments
  return { ...response, result: notes?.find((note) => note.id === id) }
}

/** The agent running this command, by its display name; `Agent` when Orca cannot tell. */
export async function callerAgentName(ctx: HandlerContext): Promise<string> {
  const sessionId = readInjectedAgentSessionId()
  const handle = process.env.ORCA_TERMINAL_HANDLE?.trim()
  try {
    if (sessionId) {
      const { result } = await ctx.client.call<AgentShowResult>('agent.show', {
        id: ORCA_SESSION_ADDRESS_PREFIX + sessionId
      })
      return formatAgentTypeLabel(result.places.find((place) => place.agent)?.agent)
    }
    if (handle) {
      const { result } = await ctx.client.call<RuntimeTerminalListResultWithoutPreview>(
        'terminal.list',
        { handles: [handle], includePreview: false, includeVisualLayouts: false }
      )
      return formatAgentTypeLabel(
        result.terminals.find((terminal) => terminal.handle === handle)?.agentIdentity
      )
    }
  } catch {
    // A name is a label; failing to read it must not lose the reply.
  }
  return formatAgentTypeLabel(null)
}
