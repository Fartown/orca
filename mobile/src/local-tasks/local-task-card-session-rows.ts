import { AGENT_STATUS_STATES } from '../../../src/shared/agent-status-types'
import type { LocalTaskSessionState } from '../../../src/shared/local-tasks/local-task-link-types'
import type { RuntimeWorktreeAgentRow } from '../../../src/shared/runtime-types'
import type { LocalTaskSessionView } from './local-task-progress-projection'
import { localTaskSessionPaneKey } from './local-task-work-navigation'

/** Agent rows of the library host's open panes, by the host's own pane key. */
export type LocalTaskPaneRows = ReadonlyMap<string, RuntimeWorktreeAgentRow>

function isAgentRow(value: unknown): value is RuntimeWorktreeAgentRow {
  if (value === null || typeof value !== 'object') {
    return false
  }
  const row = value as Record<string, unknown>
  return (
    typeof row.paneKey === 'string' &&
    typeof row.prompt === 'string' &&
    typeof row.stateStartedAt === 'number' &&
    typeof row.updatedAt === 'number' &&
    (AGENT_STATUS_STATES as readonly unknown[]).includes(row.state)
  )
}

/** Every open pane's agent row in one `worktree.ps` answer; rows this build cannot read drop alone. */
export function localTaskPaneRows(reply: unknown): LocalTaskPaneRows {
  const rows = new Map<string, RuntimeWorktreeAgentRow>()
  const worktrees =
    reply !== null && typeof reply === 'object' && 'worktrees' in reply ? reply.worktrees : null
  if (!Array.isArray(worktrees)) {
    return rows
  }
  for (const worktree of worktrees) {
    const agents =
      worktree !== null && typeof worktree === 'object' && 'agents' in worktree
        ? worktree.agents
        : null
    if (!Array.isArray(agents)) {
      continue
    }
    for (const agent of agents) {
      if (isAgentRow(agent)) {
        rows.set(agent.paneKey, agent)
      }
    }
  }
  return rows
}

const AGENT_STATE: Record<LocalTaskSessionState, RuntimeWorktreeAgentRow['state']> = {
  working: 'working',
  waiting: 'waiting',
  blocked: 'blocked',
  done: 'done',
  idle: 'done',
  exited: 'done',
  missing: 'done',
  unknown: 'done',
  unverifiable: 'working'
}

/**
 * A task's own sessions as the workspace card draws its agents: one row each, its name only.
 * An open pane keeps its live row with the last message dropped (a cut-off line says nothing);
 * a session whose pane is gone is drawn from the library's link and state.
 */
export function localTaskCardSessionRows(
  taskId: string,
  views: readonly LocalTaskSessionView[],
  panes: LocalTaskPaneRows,
  now: number
): RuntimeWorktreeAgentRow[] {
  return views
    .filter((view) => view.link.taskId === taskId)
    .map((view): RuntimeWorktreeAgentRow => {
      const paneKey = localTaskSessionPaneKey(view.link)
      const live = paneKey ? panes.get(paneKey) : undefined
      if (live) {
        return { ...live, parentPaneKey: null, lastAssistantMessage: null }
      }
      // Out of contact or closed: stale by design, so the row reads "no update" or idle, never live.
      const at = view.link.openedAt
      return {
        paneKey: paneKey ?? view.link.id,
        parentPaneKey: null,
        state: AGENT_STATE[view.state],
        agentType: view.link.agent as RuntimeWorktreeAgentRow['agentType'],
        prompt: '',
        taskTitle: null,
        displayName: null,
        lastAssistantMessage: null,
        toolName: null,
        toolInput: null,
        interrupted: view.state === 'exited',
        stateStartedAt: at,
        updatedAt: view.state === 'done' || view.state === 'idle' ? now : at
      }
    })
}
