import type {
  LocalTaskRecommendationConfirm,
  NewTaskDraft,
  RecommendationDraft,
  RecommendationEditedField
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { parseWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import type { LocalTaskWorkspacePlace } from '../local-task-link-rows'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'

/** What a confirmation links the session to: a task it creates, or one that exists. */
export type Target = { kind: 'new'; draft: NewTaskDraft } | { kind: 'existing'; taskId: string }

export function localTaskRecommendationTarget(
  draft: RecommendationDraft,
  choice: LocalTaskRecommendationConfirm['choice']
): Target | null {
  if (draft.kind === 'new') {
    return { kind: 'new', draft }
  }
  if (draft.kind === 'existing') {
    return choice && 'newTask' in choice
      ? { kind: 'new', draft: draft.fallback }
      : { kind: 'existing', taskId: draft.taskId }
  }
  if (!choice) {
    return null
  }
  if ('newTask' in choice) {
    return { kind: 'new', draft: draft.fallback }
  }
  return draft.candidateIds.includes(choice.taskId)
    ? { kind: 'existing', taskId: choice.taskId }
    : null
}

/** Field names a person changed between the recommendation and what they confirmed. */
export function changedLocalTaskRecommendationFields(
  before: RecommendationDraft | null,
  after: Target,
  earlier: readonly RecommendationEditedField[]
): RecommendationEditedField[] {
  const changed = new Set(earlier)
  const proposed = before?.kind === 'new' ? before : before?.fallback
  const proposedTarget = before?.kind === 'existing' ? before.taskId : null
  if (after.kind === 'existing' ? after.taskId !== proposedTarget : before?.kind !== 'new') {
    changed.add('target')
  }
  if (after.kind === 'new' && proposed) {
    const next = after.draft
    const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
    const checks: [RecommendationEditedField, unknown, unknown][] = [
      ['title', proposed.task.title, next.task.title],
      ['description', proposed.task.description, next.task.description],
      ['status', proposed.task.statusId, next.task.statusId],
      ['priority', proposed.task.priority, next.task.priority],
      ['labels', proposed.task.labels, next.task.labels],
      ['parent', proposed.parentId, next.parentId],
      ['project', [proposed.projectId, proposed.newProject], [next.projectId, next.newProject]]
    ]
    for (const [field, left, right] of checks) {
      if (!same(left, right)) {
        changed.add(field)
      }
    }
  }
  return [...changed]
}

/** The workspace the recommended session runs in, as a workspace link would name it. */
export function localTaskRecommendationWorkspace(
  row: LocalTaskRecommendationRow
): LocalTaskWorkspacePlace {
  const scope = parseWorkspaceKey(row.worktreeId)
  return scope?.type === 'folder'
    ? {
        hostId: row.hostId,
        kind: 'folder',
        instanceId: null,
        worktreeId: null,
        folderWorkspaceId: scope.folderWorkspaceId
      }
    : {
        hostId: row.hostId,
        kind: 'git-worktree',
        instanceId: null,
        worktreeId: row.worktreeId,
        folderWorkspaceId: null
      }
}
