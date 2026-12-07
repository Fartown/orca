import { buildLocalTaskIndex } from '../../../shared/local-tasks/local-task-grouping'
import { localTaskParentCandidates } from '../../../shared/local-tasks/local-task-hierarchy'
import type { LocalTask, LocalTaskProject } from '../../../shared/local-tasks/local-task-types'
import type {
  LocalTaskRecommendationFailureCode,
  LocalTaskRecommendationOutcome
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-output'
import type {
  NewTaskDraft,
  RecommendationDraft,
  RecommendationEditedField,
  RecommendationSuggestion
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksDatabase } from '../local-tasks-database'
import type { LocalTaskRecommendationRequest } from './local-task-recommendation-service'
import {
  readLocalTaskRecommendation,
  transitionLocalTaskRecommendation
} from './local-task-recommendation-store'

// Why fixed English: cards show their own copy per code; these only read well in logs and tools.
const FAILURE_MESSAGES: Record<LocalTaskRecommendationFailureCode, string> = {
  nothing_to_track: 'The conversation has no piece of work to track yet.',
  invalid_output: 'The agent did not answer with a usable recommendation.',
  no_project: 'There is no task project to put the task in.',
  workspace_unavailable: 'The session’s workspace is not available on this host.',
  timeout: 'The agent did not answer in time.',
  agent_not_found: 'The agent is not installed on this host.',
  agent_start_failed: 'The agent could not start on this host.',
  agent_unsupported: 'This agent cannot run task recommendations.',
  agent_unavailable: 'No agent or model is available for task recommendations on this host.',
  not_signed_in: 'The agent is not signed in on this host.',
  agent_failed: 'The agent failed while recommending a task.',
  queue_dropped: 'Waited too long in the queue and was given up.'
}

export type LocalTaskRecommendationSettlement =
  | { kind: 'outcome'; outcome: LocalTaskRecommendationOutcome }
  | { kind: 'failed'; code: LocalTaskRecommendationFailureCode }

function freshOf(draft: RecommendationDraft): NewTaskDraft {
  return draft.kind === 'new' ? draft : draft.fallback
}

/** A regeneration keeps what the person changed (section 5.6.1 `edited_json`). */
export function mergeKeptLocalTaskRecommendation(
  next: RecommendationDraft,
  kept: RecommendationDraft | null,
  edited: readonly RecommendationEditedField[]
): RecommendationDraft {
  if (!kept || edited.length === 0) {
    return next
  }
  const was = freshOf(kept)
  const now = freshOf(next)
  const has = (field: RecommendationEditedField) => edited.includes(field)
  // Why parent with project: a parent from another project cannot stay under the kept project.
  const placed = has('project') || has('parent')
  const fresh: NewTaskDraft = {
    ...now,
    task: {
      ...now.task,
      ...(has('title') ? { title: was.task.title } : {}),
      ...(has('description') ? { description: was.task.description } : {}),
      ...(has('status') ? { statusId: was.task.statusId } : {}),
      ...(has('priority') ? { priority: was.task.priority } : {}),
      ...(has('labels') ? { labels: was.task.labels } : {})
    },
    ...(has('project') ? { projectId: was.projectId, newProject: was.newProject } : {}),
    ...(placed ? { parentId: was.parentId } : {})
  }
  const base = has('target') ? kept : next
  return base.kind === 'new' ? { ...fresh, reason: next.reason } : { ...base, fallback: fresh }
}

/** A linked session's suggestion: the fields that differ from its task, never a cycle. */
function suggestionFor(
  draft: RecommendationDraft,
  task: LocalTask,
  tasks: readonly LocalTask[],
  projects: readonly LocalTaskProject[]
): RecommendationSuggestion | null {
  const fresh = freshOf(draft)
  const index = buildLocalTaskIndex(projects, tasks)
  const parents = new Set(
    localTaskParentCandidates(task, task.projectId, tasks, index).map((parent) => parent.id)
  )
  const parentId =
    fresh.projectId === task.projectId &&
    fresh.parentId !== task.parentId &&
    (fresh.parentId === null || parents.has(fresh.parentId))
      ? fresh.parentId
      : undefined
  const suggestion: RecommendationSuggestion = {
    ...(fresh.task.title !== task.title ? { title: fresh.task.title } : {}),
    ...(fresh.task.description !== task.description ? { description: fresh.task.description } : {}),
    ...(parentId !== undefined ? { parentId } : {})
  }
  return Object.keys(suggestion).length > 0 ? { ...suggestion, taskRevision: task.revision } : null
}

/**
 * Writes one analysis back, only while the row still asks for this `generation`: a stop or a
 * newer request bumped it, and their answer, not this one, decides the row.
 */
export function settleLocalTaskRecommendation(
  db: LocalTasksDatabase,
  request: LocalTaskRecommendationRequest,
  settlement: LocalTaskRecommendationSettlement,
  meta: Record<string, unknown>,
  now: number,
  library: { tasks: readonly LocalTask[]; projects: readonly LocalTaskProject[] } | null,
  fallback: NewTaskDraft | null = null
): void {
  db.transaction(() => {
    const row = readLocalTaskRecommendation(db, request.id)
    if (!row || row.closedAt !== null || row.generation !== request.generation) {
      console.info('[local-tasks:recommend]', request.id, 'result dropped: superseded')
      return
    }
    const outcome = settlement.kind === 'outcome' ? settlement.outcome : null
    const code =
      settlement.kind === 'failed'
        ? settlement.code
        : outcome?.kind === 'failed'
          ? outcome.code
          : outcome?.kind === 'none'
            ? 'nothing_to_track'
            : null
    const failure = code ? { code, message: FAILURE_MESSAGES[code] } : null
    const fullMeta = { ...meta, outcome: code ?? 'draft' }
    if (row.state === 'linked') {
      const task = library?.tasks.find((candidate) => candidate.id === row.taskId)
      const suggestion =
        outcome?.kind === 'draft' && task && library
          ? suggestionFor(outcome.draft, task, library.tasks, library.projects)
          : null
      transitionLocalTaskRecommendation(
        db,
        row.id,
        ['linked'],
        'linked',
        { suggestion, failure, meta: fullMeta },
        now
      )
      return
    }
    const draft =
      outcome?.kind === 'draft'
        ? mergeKeptLocalTaskRecommendation(outcome.draft, row.draft, row.editedFields)
        : null
    // Why: a failed or empty analysis never takes the draft away; the row keeps what it had,
    // or takes the session's own (`fallback`), and only a person who asked is told it failed.
    const kept = row.draft ?? fallback
    const told = row.origin === 'manual' ? failure : null
    transitionLocalTaskRecommendation(
      db,
      row.id,
      ['analyzing', 'pending'],
      draft || kept ? 'pending' : 'entry',
      draft
        ? { draft, draftSource: 'model', failure: null, meta: fullMeta }
        : kept
          ? {
              draft: kept,
              draftSource: row.draft ? (row.draftSource ?? 'model') : 'rule',
              failure: told,
              meta: fullMeta
            }
          : { failure, meta: fullMeta },
      now
    )
  })
}
