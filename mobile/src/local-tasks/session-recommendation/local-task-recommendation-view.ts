import type {
  LocalTask,
  LocalTaskProject
} from '../../../../src/shared/local-tasks/local-task-types'
import type {
  LocalTaskRecommendation,
  NewTaskDraft,
  RecommendationSuggestion
} from '../../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { MobileSessionTab } from '../../session/tabs/mobile-session-tabs'
import {
  localTaskSessionChoices,
  safePaneKey,
  type LocalTaskStripData
} from '../use-local-task-session-strip'
import type { LocalTaskRecommendationCopy } from './local-task-recommendation-copy'
import { localTaskRecommendationNewTask } from './local-task-recommendation-draft'

/** The open recommendation of the tab on screen, matched by pane or chat session as links are. */
export function localTaskRecommendationForTab(
  recommendations: readonly LocalTaskRecommendation[] | null | undefined,
  tab: MobileSessionTab | null
): LocalTaskRecommendation | null {
  if (!recommendations) {
    return null
  }
  if (tab?.type === 'agent-session') {
    return (
      recommendations.find(
        (entry) => entry.session.surface === 'chat' && entry.session.sessionId === tab.sessionId
      ) ?? null
    )
  }
  if (tab?.type !== 'terminal' || !tab.leafId) {
    return null
  }
  const paneKey = safePaneKey(tab.parentTabId ?? tab.id, tab.leafId)
  return paneKey
    ? (recommendations.find((entry) => entry.session.paneKey === paneKey) ?? null)
    : null
}

export function hasLocalTaskRecommendationSuggestion(
  suggestion: RecommendationSuggestion | null
): suggestion is RecommendationSuggestion {
  return (
    suggestion !== null &&
    (suggestion.title !== undefined ||
      suggestion.description !== undefined ||
      suggestion.parentId !== undefined)
  )
}

/** Whether it waits on the user: a pending recommendation, or a linked task's new suggestion. */
export function localTaskRecommendationAwaitsAnswer(
  recommendation: LocalTaskRecommendation | null
): boolean {
  if (recommendation?.state === 'pending') {
    return recommendation.draft !== null
  }
  return (
    recommendation?.state === 'linked' &&
    hasLocalTaskRecommendationSuggestion(recommendation.suggestion)
  )
}

/**
 * What "Another…" offers: the library's unfinished tasks, those of the recommendation's project
 * first, without the one already recommended.
 */
export function localTaskRecommendationChoices(
  data: LocalTaskStripData,
  recommendation: LocalTaskRecommendation
): LocalTask[] {
  const { draft } = recommendation
  const recommendedId =
    draft?.kind === 'existing'
      ? draft.taskId
      : draft?.kind === 'choose'
        ? draft.candidateIds[0]
        : undefined
  const projectId = recommendedId
    ? data.tasks.find((task) => task.id === recommendedId)?.projectId
    : draft
      ? (localTaskRecommendationNewTask(draft).projectId ?? undefined)
      : undefined
  const excluded = draft?.kind === 'existing' ? draft.taskId : null
  return localTaskSessionChoices(data, null, projectId).filter((task) => task.id !== excluded)
}

/** Where a new task would go, as the card's second line says it. */
export function localTaskRecommendationPlace(
  draft: NewTaskDraft,
  tasks: readonly LocalTask[],
  projects: readonly LocalTaskProject[],
  copy: LocalTaskRecommendationCopy
): string {
  if (draft.newProject) {
    return copy.newWithProject(draft.newProject.name)
  }
  const parent = draft.parentId ? tasks.find((task) => task.id === draft.parentId) : undefined
  if (parent) {
    return copy.newUnder(parent.title)
  }
  const project = projects.find((entry) => entry.id === draft.projectId)
  return copy.newInProject(project?.name ?? '')
}

/** "SHOP-13 · In Progress": a task's ref and the name of its status. */
export function localTaskRefAndStatus(
  task: LocalTask,
  projects: readonly LocalTaskProject[]
): string {
  const status = projects
    .find((project) => project.id === task.projectId)
    ?.statuses.find((entry) => entry.id === task.statusId)
  return status ? `${task.ref} · ${status.name}` : task.ref
}

/** What a linked task's new suggestion would change, in one line. */
export function localTaskSuggestionLine(
  suggestion: RecommendationSuggestion,
  tasks: readonly LocalTask[],
  copy: LocalTaskRecommendationCopy
): string {
  const changes: string[] = []
  if (suggestion.title !== undefined) {
    changes.push(copy.suggestTitle(suggestion.title))
  }
  if (suggestion.parentId !== undefined) {
    const parentId = suggestion.parentId
    changes.push(
      parentId === null
        ? copy.suggestTopLevel
        : copy.suggestParent(tasks.find((task) => task.id === parentId)?.title ?? '')
    )
  }
  if (suggestion.description !== undefined) {
    changes.push(copy.suggestDescription)
  }
  return copy.suggestion(changes.join(copy.changeSeparator))
}
