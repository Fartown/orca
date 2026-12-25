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
import { escapeTerminalControlCharacters } from '../../shared/terminal/output/terminal-control-character-escape'
import { SHARE_NOTE_ID_PREFIX } from '../../shared/markdown-reader/share-note'
import { folderIdOfSelector } from '../../shared/workspace/identity/workspace-scope'
import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import { getBrowserWorktreeSelector } from '../workspace-selection/workspace-selector'

type ChangedWorkspace = Partial<
  Record<'folderWorkspace' | 'worktree', { diffComments?: DiffComment[] } | null>
>

type CurrentWorkspace = { selector: string; path: string; notes: DiffComment[] }

/** A comment kept in the workspace, as `orca file comments` lists it. */
export type WorkspaceComment = {
  id: string
  /** `share-link`: written by someone outside through a shared link; `orca`: written in this Orca. */
  source: 'orca' | 'share-link'
  status: 'open' | 'sent' | 'resolved'
  body: string
  startLine: number
  endLine: number
  quote?: string
  sentTo?: string
  resolvedBy?: string
  replies: { id: string; author: string | null; body: string; createdAt: string }[]
}

export async function readCurrentWorkspace(ctx: HandlerContext): Promise<CurrentWorkspace> {
  const selector = await getBrowserWorktreeSelector(new Map(), ctx.cwd, ctx.client, 'current')
  if (!selector) {
    throw new RuntimeClientError(
      'selector_not_found',
      'No Orca workspace contains the current directory. Run this in the workspace that holds the document.'
    )
  }
  const { result } = await ctx.client.call<{
    worktree: { path: string; diffComments?: DiffComment[] }
  }>('worktree.show', { worktree: selector })
  return {
    selector,
    path: result.worktree.path,
    notes: (result.worktree.diffComments ?? []).filter((note) => note.source === 'markdown')
  }
}

/** The current workspace's comments on one file; undefined when it does not hold the file. */
export async function readWorkspaceComments(
  ctx: HandlerContext,
  sourcePath: string
): Promise<WorkspaceComment[] | undefined> {
  const workspace = await readCurrentWorkspace(ctx).catch((error: unknown) => {
    // The readers' comments were read already; having no single workspace here must not hide them.
    if (error instanceof RuntimeClientError && error.code.startsWith('selector_')) {
      return null
    }
    throw error
  })
  const filePath = workspace && pathInWorkspace(workspace.path, sourcePath)
  return workspace && filePath
    ? workspace.notes.filter((note) => note.filePath === filePath).map(workspaceComment)
    : undefined
}

/** The workspace may be registered through a link (macOS `/tmp`) that the shell's directory resolves. */
function pathInWorkspace(root: string, file: string): string | null {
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

export function workspaceComment(note: DiffComment): WorkspaceComment {
  return {
    id: note.id,
    source: note.id.startsWith(SHARE_NOTE_ID_PREFIX) ? 'share-link' : 'orca',
    status: note.resolved ? 'resolved' : note.sentAt ? 'sent' : 'open',
    body: note.body,
    startLine: note.startLine ?? note.lineNumber,
    endLine: note.lineNumber,
    ...(note.selectedText && { quote: note.selectedText }),
    ...(note.sentAt && note.sentTo && { sentTo: note.sentTo }),
    ...(note.resolved?.by && { resolvedBy: note.resolved.by }),
    replies: (note.replies ?? []).map((reply) => ({
      id: reply.id,
      author: reply.fromReader ? 'Reader' : (reply.author ?? null),
      body: reply.body,
      createdAt: new Date(reply.createdAt).toISOString()
    }))
  }
}

function block(text: string, indent: string): string {
  return escapeTerminalControlCharacters(text)
    .split('\n')
    .map((line) => indent + line)
    .join('\n')
}

export function formatWorkspaceComments(comments: readonly WorkspaceComment[]): string {
  const blocks = comments.map((comment) => {
    const lines =
      comment.startLine === comment.endLine
        ? `L${comment.endLine}`
        : `L${comment.startLine}-${comment.endLine}`
    const status =
      comment.status === 'sent' && comment.sentTo
        ? `sent to ${comment.sentTo}`
        : comment.status === 'resolved' && comment.resolvedBy
          ? `resolved by ${comment.resolvedBy}`
          : comment.status
    const source = comment.source === 'share-link' ? 'from a share link' : 'written in Orca'
    return [
      escapeTerminalControlCharacters(
        `${comment.id}  ${status}  ${source}  ${comment.endLine ? lines : 'no source line'}`,
        true
      ),
      ...(comment.quote ? [block(comment.quote, '  > ')] : []),
      block(comment.body, '  '),
      ...comment.replies.map((reply) => block(`${reply.author ?? 'User'}: ${reply.body}`, '    '))
    ].join('\n')
  })
  return ['Comments in this workspace:', ...blocks].join('\n\n')
}

/** Finds a comment by its own ID, or by the ID its reader's comment has on the shared page. */
export function findWorkspaceNote(notes: readonly DiffComment[], id: string): DiffComment {
  const note =
    notes.find((one) => one.id === id) ?? notes.find((one) => one.id === SHARE_NOTE_ID_PREFIX + id)
  if (!note) {
    throw new RuntimeClientError(
      'invalid_argument',
      `No comment ${id} on a document in the current workspace. List them with \`orca file comments <file> --json\`.`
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
