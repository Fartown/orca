import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { useAppStore } from '@/store'
import type { AgentSessionContinuationRequest } from '../../../../shared/agent-session/conversation-context/agent-session-continuation'
import { writeResultSchema } from '../../../../shared/local-tasks/local-task-result-schemas'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { localTaskOwnerSessionTabIds } from '../local-task-client-rows'
import {
  localTaskEndpointForHost,
  localTaskIdEndpoint,
  localTaskOwnerId
} from '../local-task-endpoints'
import { localTaskOwnerHostNow, writeLocalTasks } from '../local-tasks-endpoint-calls'
import { localTasksDomainStore } from '../local-tasks-domain-store'

const SEED_RESULT = lazyZodSchema(() => writeResultSchema({}))

export type LocalTaskSessionSourceNote = {
  origin: 'fork' | 'handoff'
  source: { worktreeId: string; paneKey: string }
  /** Where the new session opens; the library's host matches the first one that appears there. */
  target: { worktreeId: string; agent: string | null }
}

/**
 * After a fork or handoff launched, asks the source task's library to recommend that task for the
 * session that is about to appear. The launch just succeeded, so that host is in contact; a source
 * with no task, a library without recommendations, or a target in another library notes nothing.
 */
export function noteLocalTaskSessionSource(note: LocalTaskSessionSourceNote): void {
  const appState = useAppStore.getState()
  const sourceHostId = getExecutionHostIdForWorktree(appState, note.source.worktreeId)
  const targetHostId = getExecutionHostIdForWorktree(appState, note.target.worktreeId)
  const domain = localTasksDomainStore.getState()
  const link = domain.links.sessions.find(
    (session) =>
      session.paneKey === note.source.paneKey &&
      session.worktreeId === note.source.worktreeId &&
      session.hostId === sourceHostId
  )
  if (!link || !targetHostId) {
    return
  }
  const endpoint = localTaskIdEndpoint(link.taskId)
  const supported = domain.partitions.some(
    (partition) => partition.endpoint === endpoint && partition.recommendationsSupported
  )
  if (!supported || localTaskEndpointForHost(targetHostId) !== endpoint) {
    return
  }
  const ownerHostId = localTaskOwnerHostNow(
    endpoint,
    targetHostId,
    getRepoIdFromWorktreeId(note.target.worktreeId)
  )
  if (!ownerHostId) {
    return
  }
  const excludePaneKey =
    note.target.worktreeId === note.source.worktreeId
      ? localTaskOwnerSessionTabIds(endpoint, {
          surface: 'terminal',
          tabId: null,
          paneKey: note.source.paneKey
        }).paneKey
      : null
  void writeLocalTasks(
    endpoint,
    'localTasks.recommendations.seed',
    {
      expect: {
        hostId: ownerHostId,
        worktreeId: note.target.worktreeId,
        ...(note.target.agent ? { agent: note.target.agent } : {}),
        ...(excludePaneKey ? { excludePaneKey } : {})
      },
      sourceTaskId: localTaskOwnerId(link.taskId),
      origin: note.origin
    },
    SEED_RESULT
  ).catch((error: unknown) => {
    console.warn('[local-tasks:recommend] source note failed', error)
  })
}

/** A handoff opens in its source's workspace; only a terminal source carries its pane key. */
export function noteLocalTaskHandoffSource(
  request: Pick<AgentSessionContinuationRequest, 'worktreeId' | 'source'>,
  agent: string | null
): void {
  const paneKey = request.source.sourceLabel
  if (!paneKey) {
    return
  }
  noteLocalTaskSessionSource({
    origin: 'handoff',
    source: { worktreeId: request.worktreeId, paneKey },
    target: { worktreeId: request.worktreeId, agent }
  })
}
