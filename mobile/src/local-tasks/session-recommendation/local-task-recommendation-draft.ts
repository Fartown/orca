import type {
  NewTaskDraft,
  RecommendationDraft
} from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import {
  localTaskTitleOf,
  parseLocalTaskLabels,
  type LocalTaskDraft
} from '../local-task-form-state'

/**
 * The new task the form now describes, on top of what was recommended: a picked project replaces
 * the one the confirmation would have created, and the reason stays the host's.
 */
export function localTaskRecommendationDraftFrom(
  draft: LocalTaskDraft,
  recommended: NewTaskDraft
): NewTaskDraft {
  const keepsNewProject = draft.projectId === '' && recommended.newProject !== undefined
  return {
    kind: 'new',
    task: {
      title: localTaskTitleOf(draft),
      description: draft.description.trim(),
      ...(draft.statusId ? { statusId: draft.statusId } : {}),
      priority: draft.priority,
      labels: parseLocalTaskLabels(draft.labelsText)
    },
    projectId: draft.projectId === '' ? null : draft.projectId,
    ...(keepsNewProject ? { newProject: recommended.newProject } : {}),
    parentId: draft.parentId,
    reason: recommended.reason
  }
}

/** The task a confirmation creates when it creates one: the draft itself, or its fallback. */
export function localTaskRecommendationNewTask(draft: RecommendationDraft): NewTaskDraft {
  return draft.kind === 'new' ? draft : draft.fallback
}
