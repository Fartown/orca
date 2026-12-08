import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { writeResultSchema } from '../../../../shared/local-tasks/local-task-result-schemas'
import { isLocalTaskDraftSessionResumable } from '../../../../shared/local-tasks/session-recommendation/local-task-pending-drafts'
import type { LocalTaskRecommendation } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import { localTaskIdEndpoint, localTaskOwnerId } from '../local-task-endpoints'
import { resolveProposalAgent } from '../local-task-proposal-targets'
import { openLocalTaskAgentSession } from '../local-task-session-launch'
import { localTaskOwnerHostNow, writeLocalTasks } from '../local-tasks-endpoint-calls'

const REBIND_RESULT = lazyZodSchema(() => writeResultSchema({}))

/** What the new session is told of the ended one: its subject and how far it got. */
function carryOnPrompt(row: LocalTaskRecommendation, title: string): string {
  const reached = row.summary?.text ?? row.progress?.text ?? null
  return [
    translate(
      'localTasks.drafts.newSessionPrompt',
      'Carry on the work of an earlier session that has ended: {{title}}',
      { title }
    ),
    reached
      ? translate('localTasks.drafts.newSessionReached', 'Where it got to: {{text}}', {
          text: reached
        })
      : null
  ]
    .filter(Boolean)
    .join('\n')
}

/** Offered for an ended session that cannot be resumed, while its workspace is still here. */
export function localTaskDraftNewSessionOffered(row: LocalTaskRecommendation): boolean {
  const hostId = normalizeExecutionHostId(row.session.hostId) ?? undefined
  return (
    !isLocalTaskDraftSessionResumable(row) &&
    useAppStore.getState().getKnownWorktreeById(row.session.worktreeId, hostId) !== undefined
  )
}

/**
 * Opens a new agent session in the workspace of an ended one that cannot be resumed, its input
 * holding what the old one was about, and asks the draft's host to move the draft to that session
 * when it appears, so the work goes on under one draft.
 */
export async function carryOnLocalTaskDraftInNewSession(
  row: LocalTaskRecommendation,
  title: string
): Promise<boolean> {
  const state = useAppStore.getState()
  const { worktreeId } = row.session
  const hostId = normalizeExecutionHostId(row.session.hostId) ?? LOCAL_EXECUTION_HOST_ID
  const agent = resolveProposalAgent(state, row.agent ?? undefined)
  const endpoint = localTaskIdEndpoint(row.id)
  const ownerHostId = localTaskOwnerHostNow(
    endpoint,
    row.session.hostId,
    getRepoIdFromWorktreeId(worktreeId)
  )
  if (!agent || !ownerHostId || !state.getKnownWorktreeById(worktreeId, hostId)) {
    toast.error(
      agent
        ? translate('localTasks.drafts.continueNoWorkspace', 'Its workspace is no longer here.')
        : translate('localTasks.links.sessionFailed', 'The agent could not be started.')
    )
    return false
  }
  // Why first: the host must be waiting before the new session reports its first event.
  const asked = await writeLocalTasks(
    endpoint,
    'localTasks.recommendations.rebind',
    {
      id: localTaskOwnerId(row.id),
      expectedRevision: row.revision,
      expect: { hostId: ownerHostId, worktreeId, agent }
    },
    REBIND_RESULT
  ).catch(() => null)
  if (!asked?.ok) {
    toast.error(
      translate(
        'localTasks.drafts.newSessionRefused',
        'This draft changed meanwhile; look at it again.'
      )
    )
    return false
  }
  return openLocalTaskAgentSession({
    worktreeId,
    hostId,
    agent,
    prompt: carryOnPrompt(row, title),
    promptDelivery: 'draft',
    target: null
  })
}
