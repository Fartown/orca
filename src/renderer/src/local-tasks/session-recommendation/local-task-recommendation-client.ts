import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import {
  failureSchema,
  writeResultSchema
} from '../../../../shared/local-tasks/local-task-result-schemas'
import type { LocalTaskFailure } from '../../../../shared/local-tasks/local-task-types'
import {
  LocalTaskRecommendation,
  LocalTaskRecommendationConfirmResult,
  type LocalTaskRecommendationConfirm,
  type LocalTaskSessionRef,
  type RecommendationDraft,
  type RecommendationEditedField
} from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import {
  localTaskClientId,
  localTaskIdEndpoint,
  localTaskOwnerId,
  type LocalTaskEndpointKey
} from '../local-task-endpoints'
import {
  localTaskOwnerHostNow,
  refusedLocalTaskWrite,
  writeLocalTasks
} from '../local-tasks-endpoint-calls'
import { localTasksDomainStore } from '../local-tasks-domain-store'
import { localTaskDefaultStatusNames } from '../local-task-vocabulary-copy'
import {
  toClientLocalTaskRecommendation,
  toOwnerLocalTaskRecommendationDraft,
  toOwnerLocalTaskSessionRef
} from './local-task-recommendation-ids'

const ROW_RESULT = lazyZodSchema(() =>
  writeResultSchema({ recommendation: LocalTaskRecommendation })
)
const CONFIRM_RESULT = lazyZodSchema(() =>
  z.union([
    z.intersection(z.object({ ok: z.literal(true) }), LocalTaskRecommendationConfirmResult),
    failureSchema
  ])
)

type RowRef = Pick<LocalTaskRecommendation, 'id' | 'revision'>
type RowWrite = { ok: true; recommendation: LocalTaskRecommendation } | LocalTaskFailure
export type LocalTaskRecommendationConfirmOutcome =
  | ({ ok: true } & z.infer<typeof LocalTaskRecommendationConfirmResult>)
  | LocalTaskFailure

/** A row answer lands in the store at once, ahead of the change notice that follows it. */
function landRow(endpoint: LocalTaskEndpointKey, result: z.infer<typeof ROW_RESULT>): RowWrite {
  if (!result.ok) {
    return result
  }
  const recommendation = toClientLocalTaskRecommendation(endpoint, result.recommendation)
  localTasksDomainStore.getState().writer(endpoint).upsertRecommendation(recommendation)
  return { ok: true, recommendation }
}

async function writeRow(
  id: string,
  method: string,
  params: Record<string, unknown>
): Promise<RowWrite> {
  const endpoint = localTaskIdEndpoint(id)
  return landRow(
    endpoint,
    await writeLocalTasks(endpoint, method, { ...params, id: localTaskOwnerId(id) }, ROW_RESULT)
  )
}

function clientConfirm(
  endpoint: LocalTaskEndpointKey,
  result: z.infer<typeof CONFIRM_RESULT>
): LocalTaskRecommendationConfirmOutcome {
  if (!result.ok) {
    return result
  }
  const id = (value: string): string => localTaskClientId(endpoint, value)
  switch (result.outcome) {
    case 'linked':
      return {
        ...result,
        taskId: id(result.taskId),
        linkId: id(result.linkId),
        ...(result.projectId ? { projectId: id(result.projectId) } : {})
      }
    case 'already':
      return { ...result, taskId: id(result.taskId), linkId: id(result.linkId) }
    case 'stale': {
      const recommendation = toClientLocalTaskRecommendation(endpoint, result.recommendation)
      localTasksDomainStore.getState().writer(endpoint).upsertRecommendation(recommendation)
      return { ...result, recommendation }
    }
    case 'conflict':
      return { ...result, linkedTaskId: id(result.linkedTaskId) }
  }
}

/**
 * Session recommendation writes, each sent to the library that holds the row; ids, hosts and
 * terminal panes go out in that library's own spelling (`local-task-recommendation-ids.ts`).
 */
export const localTaskRecommendationClient = {
  /** Manual generation or regeneration for a session of `endpoint`'s library. */
  generate: async (
    endpoint: LocalTaskEndpointKey,
    session: LocalTaskSessionRef,
    keep?: { draft: RecommendationDraft; editedFields: RecommendationEditedField[] }
  ): Promise<RowWrite> => {
    const hostId = localTaskOwnerHostNow(
      endpoint,
      session.hostId,
      getRepoIdFromWorktreeId(session.worktreeId)
    )
    if (!hostId) {
      return refusedLocalTaskWrite('host_not_owned')
    }
    return landRow(
      endpoint,
      await writeLocalTasks(
        endpoint,
        'localTasks.recommendations.generate',
        {
          session: toOwnerLocalTaskSessionRef(endpoint, session, hostId),
          ...(keep
            ? {
                keep: {
                  draft: toOwnerLocalTaskRecommendationDraft(keep.draft),
                  editedFields: keep.editedFields
                }
              }
            : {})
        },
        ROW_RESULT
      )
    )
  },
  cancel: (row: Pick<LocalTaskRecommendation, 'id'>) =>
    writeRow(row.id, 'localTasks.recommendations.cancel', {}),
  edit: (row: RowRef, draft: RecommendationDraft, editedFields: RecommendationEditedField[]) =>
    writeRow(row.id, 'localTasks.recommendations.edit', {
      expectedRevision: row.revision,
      draft: toOwnerLocalTaskRecommendationDraft(draft),
      editedFields
    }),
  dismiss: (row: RowRef) =>
    writeRow(row.id, 'localTasks.recommendations.dismiss', { expectedRevision: row.revision }),
  resolveSuggestion: (row: RowRef, decision: 'apply' | 'ignore') =>
    writeRow(row.id, 'localTasks.recommendations.resolveSuggestion', {
      expectedRevision: row.revision,
      decision
    }),
  confirm: async (
    row: RowRef,
    draft: RecommendationDraft,
    choice?: LocalTaskRecommendationConfirm['choice']
  ): Promise<LocalTaskRecommendationConfirmOutcome> => {
    const endpoint = localTaskIdEndpoint(row.id)
    const result = await writeLocalTasks(
      endpoint,
      'localTasks.recommendations.confirm',
      {
        id: localTaskOwnerId(row.id),
        expectedRevision: row.revision,
        draft: toOwnerLocalTaskRecommendationDraft(draft),
        ...(choice
          ? { choice: 'taskId' in choice ? { taskId: localTaskOwnerId(choice.taskId) } : choice }
          : {}),
        // Why always: a draft naming a new project creates its statuses in this UI's language.
        statusNames: localTaskDefaultStatusNames()
      },
      CONFIRM_RESULT
    )
    return clientConfirm(endpoint, result)
  }
}
