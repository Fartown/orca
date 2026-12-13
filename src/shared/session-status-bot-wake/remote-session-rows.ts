// A paired Orca Server's sessions as its own `worktree.ps` lists them. That server observes its
// panes; this computer only compares two listings, so it never guesses a state the server did not report.
import {
  isAgentStatusState,
  type AgentStatusState
} from '../agent-status/contracts/agent-status-types'
import type { AgentPhase } from '../agent-status/lifecycle/agent-transitions'
import type { SessionStopKind } from './bot-wake-settings'
import type { SessionStopRowFacts } from './session-stop-notice-rules'
import { sessionStopQuestion } from './session-stop-question'

export type RemoteSessionRow = {
  paneKey: string
  state: AgentStatusState
  stateStartedAt: number
  /** Not the owner's own session: a coordinator's worker, a bot's chat, or anything under a bot's
   *  home, as that host's listing marks its workspace (`bot`, `botHome`). */
  excluded: boolean
  project: string | null
  workspace: string
  sessionName: string
  orcaSessionId: string | null
  lastPrompt: string
  lastReply: string
  /** A waiting row's question as the listing previews it; empty for other rows. */
  question: string
}

const REMOTE_KEY_PREFIX = 'runtime:'
const REMOTE_KEY_SEPARATOR = '\n'

/** A paired host's pane as the watch keys it, so equal pane keys on two hosts never collide. */
export function remoteSessionKey(environmentId: string, paneKey: string): string {
  return `${REMOTE_KEY_PREFIX}${environmentId}${REMOTE_KEY_SEPARATOR}${paneKey}`
}

export function parseRemoteSessionKey(
  key: string
): { environmentId: string; paneKey: string } | null {
  const at = key.indexOf(REMOTE_KEY_SEPARATOR)
  if (!key.startsWith(REMOTE_KEY_PREFIX) || at === -1) {
    return null
  }
  return {
    environmentId: key.slice(REMOTE_KEY_PREFIX.length, at),
    paneKey: key.slice(at + REMOTE_KEY_SEPARATOR.length)
  }
}

export function remoteSessionStopPhase(state: AgentStatusState): 'working' | 'done' | 'needs-you' {
  if (state === 'working') {
    return 'working'
  }
  return state === 'done' ? 'done' : 'needs-you'
}

export function remoteSessionPhase(state: AgentStatusState): AgentPhase {
  return remoteSessionStopPhase(state)
}

/** The row as the stop rules read it. */
export function remoteSessionRowFacts(row: RemoteSessionRow): SessionStopRowFacts {
  return {
    stateStartedAt: row.stateStartedAt,
    excluded: row.excluded,
    orcaSessionId: row.orcaSessionId
  }
}

/** A listing tells a finished turn from a waiting one, not a failed turn from a finished one. */
export function remoteSessionStopKind(state: AgentStatusState): SessionStopKind | null {
  if (state === 'working') {
    return null
  }
  return state === 'done' ? 'turn-finished' : 'needs-input'
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** Rows that cannot be read are left out: an unknown shape is never taken as a stop. */
export function readRemoteSessionRows(worktrees: readonly unknown[]): RemoteSessionRow[] {
  const rows: RemoteSessionRow[] = []
  for (const entry of worktrees) {
    const worktree = record(entry)
    if (!worktree || !Array.isArray(worktree.agents)) {
      continue
    }
    const workspace = text(worktree.displayName) ?? text(worktree.branch) ?? 'workspace'
    const project = worktree.workspaceKind === 'folder-workspace' ? null : text(worktree.repo)
    // The host applies its own bot-home rule (homes and the lineage below them) and reports the result.
    const botOwned = worktree.botHome === true || text(worktree.bot) !== null
    for (const candidate of worktree.agents) {
      const agent = record(candidate)
      const paneKey = text(agent?.paneKey)
      if (
        !agent ||
        !paneKey ||
        !isAgentStatusState(agent.state) ||
        typeof agent.stateStartedAt !== 'number' ||
        !Number.isFinite(agent.stateStartedAt)
      ) {
        continue
      }
      rows.push({
        paneKey,
        state: agent.state,
        stateStartedAt: agent.stateStartedAt,
        excluded: botOwned || text(agent.parentPaneKey) !== null,
        project,
        workspace,
        sessionName:
          text(agent.conversationName) ??
          text(agent.displayName) ??
          text(agent.taskTitle) ??
          text(agent.agentType) ??
          'agent',
        orcaSessionId: text(agent.orcaSessionId),
        lastPrompt: text(agent.prompt) ?? '',
        lastReply: text(agent.lastAssistantMessage) ?? '',
        question:
          remoteSessionStopKind(agent.state) === 'needs-input'
            ? sessionStopQuestion({
                toolName: text(agent.toolName),
                toolInput: text(agent.toolInput)
              })
            : ''
      })
    }
  }
  return rows
}

export type RemoteSessionKnown = { state: AgentStatusState; stateStartedAt: number }

export type RemoteSessionChange =
  | { paneKey: string; row: RemoteSessionRow }
  /** The pane left the listing. */
  | { paneKey: string; row: null }

/** The panes whose state or stay differs from the last listing, and those that left it. */
export function diffRemoteSessionRows(
  known: ReadonlyMap<string, RemoteSessionKnown>,
  rows: readonly RemoteSessionRow[]
): RemoteSessionChange[] {
  const changes: RemoteSessionChange[] = []
  const listed = new Set<string>()
  for (const row of rows) {
    listed.add(row.paneKey)
    const before = known.get(row.paneKey)
    if (!before || before.state !== row.state || before.stateStartedAt !== row.stateStartedAt) {
      changes.push({ paneKey: row.paneKey, row })
    }
  }
  for (const paneKey of known.keys()) {
    if (!listed.has(paneKey)) {
      changes.push({ paneKey, row: null })
    }
  }
  return changes
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** A pane's read mark out of a server's `agentActivity.marks` answer to a read from scratch. */
export function remoteSessionReadMark(result: unknown, paneKey: string): number | undefined {
  const marks = isRecord(result) ? result.marks : undefined
  const reads = isRecord(marks) ? marks.acknowledgedAgentsByPaneKey : undefined
  if (!isRecord(reads) || !Object.hasOwn(reads, paneKey)) {
    return undefined
  }
  const at = reads[paneKey]
  return typeof at === 'number' && Number.isFinite(at) && at > 0 ? at : undefined
}
