import type { LocalTaskStatusCategory } from '../../../../src/shared/local-tasks/local-task-model'
import type { LocalTask } from '../../../../src/shared/local-tasks/local-task-types'
import type {
  LocalTaskRecommendation,
  LocalTaskRecommendationConfirmResult,
  NewTaskDraft
} from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { RpcSendParams } from '../../../../src/shared/rpc-contract/rpc-send-params'
import type { LocalTasksApi, LocalTaskWriteOutcome } from '../local-tasks-api'
import type { LocalTasksCopy } from '../local-tasks-copy'
import { localTaskWriteMessage } from '../local-task-failure-message'
import { sendLocalTaskWrite, type LocalTaskOperationIds } from '../local-task-operation-ids'
import type { LocalTaskRecommendationCopy } from './local-task-recommendation-copy'
import { localTaskRecommendationNewTask } from './local-task-recommendation-draft'

export type LocalTaskRecommendationConfirmPayload = Omit<
  RpcSendParams<'localTasks.recommendations.confirm'>,
  'clientOperationId'
>
type StatusNames = Record<LocalTaskStatusCategory, string>

/** A new project made by the confirmation gets the same status names the phone gives any project. */
function namedStatuses(draft: NewTaskDraft, statusNames: StatusNames) {
  return draft.newProject ? { statusNames } : {}
}

/** Confirming as recommended; a `choose` draft needs the candidate the user picked. */
export function confirmAsRecommended(
  recommendation: LocalTaskRecommendation,
  statusNames: StatusNames,
  pickedTaskId?: string
): LocalTaskRecommendationConfirmPayload | null {
  const { draft } = recommendation
  if (!draft || (draft.kind === 'choose' && !pickedTaskId)) {
    return null
  }
  return {
    id: recommendation.id,
    expectedRevision: recommendation.revision,
    draft,
    ...(draft.kind === 'choose' && pickedTaskId ? { choice: { taskId: pickedTaskId } } : {}),
    ...(draft.kind === 'new' ? namedStatuses(draft, statusNames) : {})
  }
}

/** Linking to a task the user chose instead: an `existing` draft naming it. */
export function confirmForTask(
  recommendation: LocalTaskRecommendation,
  taskId: string
): LocalTaskRecommendationConfirmPayload | null {
  const { draft } = recommendation
  if (!draft) {
    return null
  }
  return {
    id: recommendation.id,
    expectedRevision: recommendation.revision,
    draft: {
      kind: 'existing',
      taskId,
      reason: draft.reason,
      fallback: localTaskRecommendationNewTask(draft)
    }
  }
}

/** Creating the new task as the user edited it. */
export function confirmWithNewTask(
  recommendation: LocalTaskRecommendation,
  newTask: NewTaskDraft,
  statusNames: StatusNames
): LocalTaskRecommendationConfirmPayload | null {
  const { draft } = recommendation
  if (!draft) {
    return null
  }
  const base = { id: recommendation.id, expectedRevision: recommendation.revision }
  return draft.kind === 'new'
    ? { ...base, draft: newTask, ...namedStatuses(newTask, statusNames) }
    : {
        ...base,
        draft: { ...draft, fallback: newTask },
        choice: { newTask: true },
        ...namedStatuses(newTask, statusNames)
      }
}

type ConfirmRead = { taskId: string } | { message: string | null }

/** The task a confirmation linked, or what to tell the user instead. */
export function readRecommendationConfirm(
  outcome: LocalTaskWriteOutcome<LocalTaskRecommendationConfirmResult>,
  copy: LocalTasksCopy,
  recommendCopy: LocalTaskRecommendationCopy,
  tasks: readonly LocalTask[]
): ConfirmRead {
  if (outcome.kind !== 'ok') {
    return { message: localTaskWriteMessage(copy, outcome) }
  }
  const result = outcome.value
  switch (result.outcome) {
    case 'linked':
    case 'already':
      return { taskId: result.taskId }
    case 'stale':
      return { message: recommendCopy.stale }
    case 'conflict': {
      const title = tasks.find((task) => task.id === result.linkedTaskId)?.title
      return { message: title ? recommendCopy.conflict(title) : recommendCopy.conflictUnnamed }
    }
  }
}

/** Sends one confirmation under its operation ids and reads what it came to. */
export async function sendRecommendationConfirm(
  api: LocalTasksApi,
  ids: LocalTaskOperationIds,
  payload: LocalTaskRecommendationConfirmPayload,
  messages: { copy: LocalTasksCopy; recommend: LocalTaskRecommendationCopy },
  tasks: readonly LocalTask[]
): Promise<ConfirmRead> {
  const outcome = await sendLocalTaskWrite(ids, payload, api.confirmRecommendation)
  return readRecommendationConfirm(outcome, messages.copy, messages.recommend, tasks)
}
