import type { AiVaultSession } from '../../../../src/shared/ai-vault-types'
import type {
  LocalTaskAttentionItem,
  LocalTaskLinks,
  LocalTaskProgressSnapshot
} from '../../../../src/shared/local-tasks/local-task-link-types'
import { isPathInsideOrEqual } from '../../../../src/shared/cross-platform-path'
import type { ExecutionHostId } from '../../../../src/shared/execution-host'
import type { RuntimeWorktreeAgentRow } from '../../../../src/shared/runtime-types'
import { parsePaneKey } from '../../../../src/shared/stable-pane-id'
import { localTaskSessionPaneKey } from '../../local-tasks/local-task-work-navigation'
import { agentDotState, agentRowTimeAt, type AgentDotState } from '../../worktree/agent-row-display'

export type WorkSessionBucket = 'running' | 'attention' | 'ended'
export type WorkSessionSegment = 'all' | WorkSessionBucket

/** A server the desktop relays the phone to (an SSH host's managed runtime), as the desktop sees it now. */
export type WorkSessionServer = { hostId: ExecutionHostId; label: string; reachable: boolean }

export type WorkSession = {
  /** Unique across hosts: a live pane, or a closed history record. */
  key: string
  hostId: string
  /** Where it runs when not on the paired desktop itself. */
  server: WorkSessionServer | null
  kind: 'live' | 'history'
  worktreeId: string | null
  paneKey: string | null
  /** The session's own name; empty when the host gave none. */
  title: string
  task: { id: string; title: string } | null
  agent: string | null
  dot: AgentDotState
  /** What a linked task's session waits on the user for, as its library records it. */
  attention: LocalTaskAttentionItem | null
  bucket: WorkSessionBucket | null
  /** When it entered its current state: the last turn's end for an ended session. */
  at: number
  message: string | null
  history: AiVaultSession | null
}

/** The fields a `worktree.ps` row carries that a session list reads. */
export type WorkSessionWorktree = {
  worktreeId: string
  path?: string
  agents?: readonly RuntimeWorktreeAgentRow[] | null
}

export type WorkSessionTaskLibrary = {
  links: LocalTaskLinks
  tasks: readonly { id: string; title: string }[]
  snapshot: LocalTaskProgressSnapshot | null
}

export function workSessionBucket(
  dot: AgentDotState,
  attention: Pick<LocalTaskAttentionItem, 'kind'> | null
): WorkSessionBucket | null {
  if (attention && attention.kind !== 'unread-done') {
    return 'attention'
  }
  switch (dot) {
    case 'working':
    case 'monitoring':
      return 'running'
    case 'waiting':
    case 'blocked':
      return 'attention'
    case 'done':
    case 'idle':
    case 'interrupted':
    case 'failed':
      return 'ended'
    case 'unverifiable':
    case 'unconfirmed':
      // Out of contact is not an ending; such a session lists only under All.
      return null
  }
}

/** One session per root agent pane; spawned children show inside their parent's session. */
export function liveWorkSessions(
  hostId: string,
  worktrees: readonly WorkSessionWorktree[],
  now: number,
  server: WorkSessionServer | null = null
): WorkSession[] {
  return worktrees.flatMap((worktree) =>
    (worktree.agents ?? [])
      .filter((row) => row.parentPaneKey === null)
      .map((row): WorkSession => {
        const dot = agentDotState(row, now)
        return {
          key: [hostId, server?.hostId ?? '', row.paneKey].join('\u0000'),
          hostId,
          server,
          kind: 'live',
          worktreeId: worktree.worktreeId,
          paneKey: row.paneKey,
          title: row.conversationName?.trim() || row.displayName?.trim() || row.prompt.trim(),
          task: null,
          agent: row.agentType,
          dot,
          attention: null,
          bucket: workSessionBucket(dot, null),
          at: agentRowTimeAt(row),
          message: row.lastAssistantMessage?.trim() || null,
          history: null
        }
      })
  )
}

/**
 * Names each live session's task from its host's library. Links key on the host's own pane key
 * (a chat link derives it from its session id); an unclaimed terminal link has only its tab, so
 * it names a session only when that tab holds exactly one pane.
 */
export function withWorkSessionTasks(
  sessions: readonly WorkSession[],
  library: WorkSessionTaskLibrary
): WorkSession[] {
  const titles = new Map(library.tasks.map((task) => [task.id, task.title]))
  const byPane = new Map<string, { taskId: string; linkId: string }>()
  const unclaimedByTab = new Map<string, { taskId: string; linkId: string }>()
  for (const link of library.links.sessions) {
    if (link.executionOrigin) {
      continue
    }
    const paneKey = localTaskSessionPaneKey(link)
    if (paneKey) {
      byPane.set(paneKey, { taskId: link.taskId, linkId: link.id })
    } else if (link.tabId) {
      unclaimedByTab.set(link.tabId, { taskId: link.taskId, linkId: link.id })
    }
  }
  const panesPerTab = new Map<string, number>()
  for (const session of sessions) {
    const tabId = session.paneKey ? parsePaneKey(session.paneKey)?.tabId : undefined
    if (tabId) {
      panesPerTab.set(tabId, (panesPerTab.get(tabId) ?? 0) + 1)
    }
  }
  const waiting = new Map((library.snapshot?.items ?? []).map((item) => [item.taskSessionId, item]))
  return sessions.map((session) => {
    if (session.kind !== 'live' || !session.paneKey) {
      return session
    }
    const tabId = parsePaneKey(session.paneKey)?.tabId
    const link =
      byPane.get(session.paneKey) ??
      (tabId && panesPerTab.get(tabId) === 1 ? unclaimedByTab.get(tabId) : undefined)
    const title = link ? titles.get(link.taskId) : undefined
    if (!link || title === undefined) {
      return session
    }
    const attention = waiting.get(link.linkId) ?? null
    return {
      ...session,
      task: { id: link.taskId, title },
      attention,
      bucket: workSessionBucket(session.dot, attention)
    }
  })
}

function lastAssistantLine(session: AiVaultSession): string | null {
  const last = session.previewMessages?.findLast((message) => message.role === 'assistant')
  return last?.text.trim() || null
}

/** The workspace a closed session ran in: the deepest one holding its working directory. */
function historyWorktreeId(
  cwd: string | null | undefined,
  worktrees: readonly WorkSessionWorktree[]
): string | null {
  if (!cwd) {
    return null
  }
  let best: { id: string; depth: number } | null = null
  for (const worktree of worktrees) {
    if (worktree.path && isPathInsideOrEqual(worktree.path, cwd)) {
      const depth = worktree.path.length
      if (!best || depth > best.depth) {
        best = { id: worktree.worktreeId, depth }
      }
    }
  }
  return best?.id ?? null
}

/** Closed sessions from the host's history, minus the ones still open as live panes. */
export function historyWorkSessions(
  hostId: string,
  history: readonly AiVaultSession[],
  worktrees: readonly WorkSessionWorktree[]
): WorkSession[] {
  const liveTranscripts = liveTranscriptPaths(worktrees)
  return history
    .filter((session) => !session.subagent && !liveTranscripts.has(session.filePath))
    .map((session): WorkSession => {
      const at = Date.parse(session.updatedAt ?? session.modifiedAt)
      return {
        key: `${hostId}\u0000history\u0000${session.id}`,
        hostId,
        server: null,
        kind: 'history',
        worktreeId: historyWorktreeId(session.cwd, worktrees),
        paneKey: null,
        title: session.title?.trim() ?? '',
        task: null,
        agent: session.agent,
        dot: 'done',
        attention: null,
        bucket: 'ended',
        at: Number.isFinite(at) ? at : 0,
        message: lastAssistantLine(session),
        history: session
      }
    })
}

/** Transcript files of a host's open panes, so history does not list them twice. */
export function liveTranscriptPaths(worktrees: readonly WorkSessionWorktree[]): Set<string> {
  return new Set(
    worktrees.flatMap((worktree) =>
      (worktree.agents ?? []).flatMap((row) => (row.transcriptPath ? [row.transcriptPath] : []))
    )
  )
}

/** Whether the phone can reach where the session runs: its desktop, and the server it relays to. */
export function workSessionInContact(
  session: Pick<WorkSession, 'hostId' | 'server'>,
  inContact: (hostId: string) => boolean
): boolean {
  return inContact(session.hostId) && (session.server?.reachable ?? true)
}

/**
 * A host out of contact can vouch for none of its sessions: they stay listed (greyed) under All
 * only, neither running nor waiting nor ended, until the host is back and read again.
 */
export function withHostContact(
  sessions: readonly WorkSession[],
  inContact: (hostId: string) => boolean
): WorkSession[] {
  return sessions.map((session) =>
    session.bucket !== null && !workSessionInContact(session, inContact)
      ? { ...session, bucket: null }
      : session
  )
}

/** Newest first: by when each session last ended its turn or changed state. */
export function sessionsInSegment(
  sessions: readonly WorkSession[],
  segment: WorkSessionSegment
): WorkSession[] {
  return sessions
    .filter((session) => segment === 'all' || session.bucket === segment)
    .sort((a, b) => b.at - a.at || a.key.localeCompare(b.key))
}

export type WorkSessionDay = 'today' | 'yesterday' | 'week' | 'earlier'

export function workSessionDay(at: number, now: number): WorkSessionDay {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  const today = start.getTime()
  const day = 24 * 60 * 60 * 1000
  if (at >= today) {
    return 'today'
  }
  if (at >= today - day) {
    return 'yesterday'
  }
  return at >= today - 6 * day ? 'week' : 'earlier'
}
