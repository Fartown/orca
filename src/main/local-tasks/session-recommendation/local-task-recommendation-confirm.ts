import { isTerminalLocalTaskCategory } from '../../../shared/local-tasks/local-task-model'
import { LOCAL_TASK_RECOMMEND_MAX_DEPTH } from '../../../shared/local-tasks/local-task-hierarchy'
import type {
  LocalTaskEventSource,
  LocalTaskFailure,
  LocalTaskResult
} from '../../../shared/local-tasks/local-task-types'
import type {
  LocalTaskRecommendationConfirm,
  LocalTaskRecommendationConfirmResult,
  LocalTaskRecommendationResolveSuggestion,
  NewTaskDraft
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { findSessionConflict, findWorkspaceOwner, readSessionLink } from '../local-task-link-rows'
import { createLocalTask } from '../local-task-mutations'
import { createLocalTaskProject } from '../local-task-project-mutations'
import { recordLocalTaskSession } from '../local-task-session-links'
import { readLocalTask, readLocalTaskLineageIds } from '../local-task-store'
import { readLocalTaskProject, readLocalTaskProjects } from '../local-task-project-store'
import { updateLocalTask } from '../local-task-update'
import { linkLocalTaskWorkspace } from '../local-task-workspace-links'
import {
  changedLocalTaskRecommendationFields,
  localTaskRecommendationTarget,
  localTaskRecommendationWorkspace
} from './local-task-recommendation-confirm-target'
import {
  toLocalTaskRecommendation,
  type LocalTaskRecommendationRow
} from './local-task-recommendation-rows'
import {
  findOpenLocalTaskRecommendation,
  readLocalTaskRecommendation,
  transitionLocalTaskRecommendation
} from './local-task-recommendation-store'

type ConfirmOutcome = LocalTaskResult<LocalTaskRecommendationConfirmResult>
type RowResult = LocalTaskResult<{ recommendation: ReturnType<typeof toLocalTaskRecommendation> }>

const STALE: LocalTaskFailure = { ok: false, code: 'stale' }

function stale(row: LocalTaskRecommendationRow): ConfirmOutcome {
  return { ok: true, outcome: 'stale', recommendation: toLocalTaskRecommendation(row) }
}

function createDraftTask(
  db: LocalTasksDatabase,
  input: LocalTaskRecommendationConfirm,
  draft: NewTaskDraft,
  source: LocalTaskEventSource,
  now: number
): LocalTaskResult<{ taskId: string; projectId?: string }> {
  let projectId = draft.projectId
  let createdProjectId: string | undefined
  const repoId = draft.newProject?.repoId
  // Why: another session's confirm may have made the repo's project since this draft was written.
  const bound = repoId
    ? readLocalTaskProjects(db).findLast((project) => project.repos.includes(repoId))
    : undefined
  if (bound) {
    projectId = bound.id
  } else if (draft.newProject) {
    const project = createLocalTaskProject(
      db,
      {
        clientOperationId: input.clientOperationId,
        name: draft.newProject.name,
        prefix: draft.newProject.prefix,
        repos: [draft.newProject.repoId],
        statusNames: input.statusNames
      },
      now
    )
    if (!project.ok) {
      return project
    }
    projectId = project.project.id
    createdProjectId = project.project.id
  }
  if (!projectId || !readLocalTaskProject(db, projectId)) {
    return { ok: false, code: projectId ? 'not_found' : 'invalid_argument' }
  }
  if (
    draft.parentId &&
    readLocalTaskLineageIds(db, draft.parentId).length >= LOCAL_TASK_RECOMMEND_MAX_DEPTH
  ) {
    return { ok: false, code: 'parent_invalid' }
  }
  const created = createLocalTask(
    db,
    {
      clientOperationId: input.clientOperationId,
      projectId,
      title: draft.task.title,
      description: draft.task.description,
      statusId: draft.task.statusId,
      priority: draft.task.priority,
      labels: draft.task.labels,
      parentId: draft.parentId
    },
    source,
    now
  )
  if (!created.ok) {
    return created
  }
  return { ok: true, taskId: created.task.id, projectId: createdProjectId }
}

/**
 * Confirms a pending recommendation in one write: the project and task it names when new, the
 * session link, and the workspace when it has no task yet. A linked, changed or taken session is
 * an answer (`already` / `stale` / `conflict`), not a failure, and writes nothing.
 */
export function confirmLocalTaskRecommendation(
  db: LocalTasksDatabase,
  input: LocalTaskRecommendationConfirm,
  source: LocalTaskEventSource,
  now: number,
  selfInstallationId?: string | null
): ConfirmOutcome {
  const row = readLocalTaskRecommendation(db, input.id)
  // Why a closed pending row passes: an ended session's draft is still there to answer (#203).
  if (!row || (row.closedAt !== null && row.state !== 'pending')) {
    return { ok: false, code: 'not_found' }
  }
  // Why: a newer agent session may run in the pane now, and the link must not claim that one.
  const paneKey =
    row.closedAt !== null &&
    row.paneKey &&
    findOpenLocalTaskRecommendation(db, { hostId: row.hostId, paneKey: row.paneKey })
      ? null
      : row.paneKey
  if (row.state === 'linked') {
    const link = row.linkId ? readSessionLink(db, row.linkId) : null
    if (!link) {
      return stale(row)
    }
    // Why by origin: a link made by hand moves the row to linked too, and that is a conflict.
    return link.linkedVia === 'recommend'
      ? { ok: true, outcome: 'already', taskId: link.taskId, linkId: link.id }
      : { ok: true, outcome: 'conflict', linkedTaskId: link.taskId }
  }
  if (row.state !== 'pending' || row.revision !== input.expectedRevision) {
    return stale(row)
  }
  const holder = findSessionConflict(
    db,
    { hostId: row.hostId, paneKey, sessionId: row.sessionId },
    null,
    selfInstallationId
  )
  if (holder) {
    return { ok: true, outcome: 'conflict', linkedTaskId: holder.taskId }
  }
  const target = localTaskRecommendationTarget(input.draft, input.choice)
  if (!target) {
    return { ok: false, code: 'invalid_argument' }
  }
  let taskId: string
  let projectId: string | undefined
  if (target.kind === 'existing') {
    const task = readLocalTask(db, target.taskId)
    const category = task
      ? readLocalTaskProject(db, task.projectId)?.statuses.find((s) => s.id === task.statusId)
          ?.category
      : undefined
    if (!task || !category || isTerminalLocalTaskCategory(category)) {
      return stale(row)
    }
    taskId = task.id
  } else {
    const created = createDraftTask(db, input, target.draft, source, now)
    if (!created.ok) {
      return created
    }
    taskId = created.taskId
    projectId = created.projectId
  }
  const session = recordLocalTaskSession(
    db,
    {
      clientOperationId: input.clientOperationId,
      taskId,
      hostId: row.hostId,
      worktreeId: row.worktreeId,
      surface: row.surface,
      paneKey: paneKey ?? undefined,
      sessionId: row.sessionId ?? undefined,
      providerSession: row.providerSessionId ?? undefined,
      agent: row.agent ?? undefined,
      linkedVia: 'recommend'
    },
    source,
    now,
    selfInstallationId
  )
  if (!session.ok) {
    return session
  }
  const place = localTaskRecommendationWorkspace(row)
  if (target.kind === 'new' && !findWorkspaceOwner(db, place, taskId)) {
    const workspace = linkLocalTaskWorkspace(
      db,
      {
        clientOperationId: input.clientOperationId,
        taskId,
        hostId: place.hostId,
        kind: place.kind,
        worktreeId: place.worktreeId ?? undefined,
        folderWorkspaceId: place.folderWorkspaceId ?? undefined,
        repoId: place.worktreeId ? getRepoIdFromWorktreeId(place.worktreeId) : undefined,
        linkedVia: 'recommend'
      },
      source,
      now
    )
    if (!workspace.ok) {
      return workspace
    }
  }
  transitionLocalTaskRecommendation(
    db,
    row.id,
    ['pending', 'linked'],
    'linked',
    {
      draft: input.draft,
      editedFields: changedLocalTaskRecommendationFields(row.draft, target, row.editedFields),
      taskId,
      linkId: session.session.id
    },
    now,
    undefined,
    true
  )
  return {
    ok: true,
    outcome: 'linked',
    taskId,
    linkId: session.session.id,
    ...(projectId ? { projectId } : {})
  }
}

/**
 * A linked session's new suggestion: applying it is an ordinary task update against the task's
 * revision when it was made, so an edit since then refuses instead of being overwritten.
 */
export function resolveLocalTaskRecommendationSuggestion(
  db: LocalTasksDatabase,
  input: LocalTaskRecommendationResolveSuggestion,
  source: LocalTaskEventSource,
  now: number
): RowResult {
  const row = readLocalTaskRecommendation(db, input.id)
  if (
    !row ||
    row.state !== 'linked' ||
    row.revision !== input.expectedRevision ||
    !row.suggestion ||
    !row.taskId
  ) {
    return STALE
  }
  const { suggestion } = row
  if (input.decision === 'apply') {
    if (
      suggestion.parentId &&
      readLocalTaskLineageIds(db, suggestion.parentId).length >= LOCAL_TASK_RECOMMEND_MAX_DEPTH
    ) {
      return { ok: false, code: 'parent_invalid' }
    }
    const updated = updateLocalTask(
      db,
      {
        clientOperationId: input.clientOperationId,
        taskId: row.taskId,
        expectedRevision: suggestion.taskRevision,
        patch: {
          ...(suggestion.title !== undefined ? { title: suggestion.title } : {}),
          ...(suggestion.description !== undefined ? { description: suggestion.description } : {}),
          ...(suggestion.parentId !== undefined ? { parentId: suggestion.parentId } : {})
        }
      },
      source,
      now
    )
    if (!updated.ok) {
      return updated
    }
  }
  const moved = transitionLocalTaskRecommendation(
    db,
    row.id,
    ['linked'],
    'linked',
    { suggestion: null },
    now
  )
  return moved.ok ? { ok: true, recommendation: toLocalTaskRecommendation(moved.row) } : STALE
}
