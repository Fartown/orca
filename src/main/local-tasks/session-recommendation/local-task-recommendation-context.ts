import { buildLocalTaskIndex } from '../../../shared/local-tasks/local-task-grouping'
import type { LocalTask, LocalTaskProject } from '../../../shared/local-tasks/local-task-types'
import {
  buildLocalTaskRuleDraft,
  localTaskRuleDraftTitle
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-rule-draft'
import type {
  NewTaskDraft,
  RecommendationDraft
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { boundLocalTaskRecommendationContext } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-context-budget'
import type {
  LocalTaskRecommendationFailureCode,
  LocalTaskRecommendationOutputScope
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-output'
import { renderLocalTaskRecommendationPrompt } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-prompt'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { readLocalTaskProjects } from '../local-task-project-store'
import { readLocalTasks } from '../local-task-store'
import type {
  LocalTaskRecommendationConversation,
  LocalTaskRecommendationPorts
} from './local-task-recommendation-ports'
import {
  toLocalTaskRecommendationRow,
  type LocalTaskRecommendationRow
} from './local-task-recommendation-rows'

export type LocalTaskRecommendationGathered =
  | {
      ok: true
      prompt: string
      scope: LocalTaskRecommendationOutputScope
      cwd: string
      size: number
      agent: string | null
      tasks: LocalTask[]
      projects: LocalTaskProject[]
      /** The session's own draft, kept when the analysis gives none. */
      fallback: NewTaskDraft | null
    }
  | { ok: false; code: LocalTaskRecommendationFailureCode }

const DECISION_ROWS = 100
const DECISIONS = 10

function draftTarget(draft: RecommendationDraft, refOf: (id: string) => string): string {
  if (draft.kind === 'existing') {
    return `existing task ${refOf(draft.taskId)}`
  }
  if (draft.kind === 'choose') {
    return `one of ${draft.candidateIds.map(refOf).join(', ')}`
  }
  const parent = draft.parentId ? ` under ${refOf(draft.parentId)}` : ''
  return `new task "${draft.task.title}"${parent}`
}

function draftProjectId(draft: RecommendationDraft, tasksById: ReadonlyMap<string, LocalTask>) {
  const fresh = draft.kind === 'new' ? draft : draft.fallback
  return draft.kind === 'existing'
    ? (tasksById.get(draft.taskId)?.projectId ?? fresh.projectId)
    : fresh.projectId
}

/** What the person did with this project's latest recommendations; names tasks, never talk. */
function readDecisions(
  db: LocalTasksDatabase,
  exceptId: string,
  boundProjectIds: ReadonlySet<string>,
  tasksById: ReadonlyMap<string, LocalTask>
): string[] {
  const refOf = (id: string) => tasksById.get(id)?.ref ?? 'a removed task'
  return db
    .prepare(
      `SELECT * FROM local_task_session_recommendations
       WHERE id != ? AND draft_json IS NOT NULL AND failure_json IS NULL
         AND (state = 'linked' OR (state = 'entry' AND json_extract(meta_json, '$.declined') = 1))
       ORDER BY updated_at DESC LIMIT ${DECISION_ROWS}`
    )
    .all(exceptId)
    .flatMap((raw) => {
      const row = toLocalTaskRecommendationRow(raw)
      const draft = row?.draft
      if (!row || !draft) {
        return []
      }
      const projectId = row.taskId
        ? tasksById.get(row.taskId)?.projectId
        : draftProjectId(draft, tasksById)
      if (!projectId || !boundProjectIds.has(projectId)) {
        return []
      }
      const outcome =
        row.state === 'entry'
          ? 'declined'
          : row.editedFields.length > 0
            ? `confirmed after changing ${row.editedFields.join(', ')}${row.taskId ? `, filed under ${refOf(row.taskId)}` : ''}`
            : 'confirmed as recommended'
      return [`Recommended ${draftTarget(draft, refOf)}: ${outcome}`]
    })
    .slice(0, DECISIONS)
}

async function settled<T>(read: Promise<T>, fallback: T): Promise<T> {
  try {
    return await read
  } catch {
    return fallback
  }
}

/**
 * Section 5.6.3's material for one row, read inside this host: the conversation, the workspace's
 * git (folder workspaces have none), the candidate tasks and the person's earlier decisions.
 * `recorded` is what the monitor saw in status rows, for an agent Orca has no transcript reader for.
 */
export async function gatherLocalTaskRecommendationContext(
  db: LocalTasksDatabase,
  ports: LocalTaskRecommendationPorts,
  row: LocalTaskRecommendationRow,
  recorded: LocalTaskRecommendationConversation | undefined
): Promise<LocalTaskRecommendationGathered> {
  const workspace = await settled(ports.workspace(row.worktreeId), null)
  if (!workspace?.local) {
    return { ok: false, code: 'workspace_unavailable' }
  }
  const chat = row.sessionId ? ports.chat(row.sessionId) : null
  const read =
    row.surface === 'chat' && row.sessionId
      ? await settled(ports.readChatConversation(row.sessionId), null)
      : row.paneKey
        ? await settled(ports.readTerminalConversation(row.paneKey), null)
        : null
  const conversation = read && read.userMessages.length > 0 ? read : (recorded ?? read)
  const [work, requirements] = await Promise.all([
    workspace.folder ? null : settled(ports.readWork(row.worktreeId), null),
    settled(ports.readRequirements(workspace.path), [])
  ])
  const tasks = readLocalTasks(db)
  const projects = readLocalTaskProjects(db)
  const index = buildLocalTaskIndex(projects, tasks)
  const orcaProject = workspace.orcaProject
  const bound = new Set(
    orcaProject ? projects.filter((p) => p.repos.includes(orcaProject.id)).map((p) => p.id) : []
  )
  // Why the source task too: a regenerated fork should still see where it came from.
  const current = index.tasksById.get(row.taskId ?? row.source?.taskId ?? '')
  const bounded = boundLocalTaskRecommendationContext({
    sessionTitle: chat?.title ?? row.title,
    userMessages: conversation?.userMessages ?? [],
    conclusions: conversation?.replies ?? [],
    turnNotes: row.turnNotes,
    work: work
      ? { ...work, pullRequest: workspace.pullRequest }
      : workspace.pullRequest
        ? { branch: null, files: [], commits: [], pullRequest: workspace.pullRequest }
        : null,
    tasks,
    projects,
    orcaProjectId: orcaProject?.id ?? null,
    requirements,
    decisions: readDecisions(db, row.id, bound, index.tasksById),
    currentTask: current
      ? { ref: current.ref, title: current.title, description: current.description }
      : null
  })
  return {
    ok: true,
    prompt: renderLocalTaskRecommendationPrompt(bounded.context),
    scope: { offeredRefs: bounded.offeredRefs, tasks, projects, orcaProject },
    cwd: workspace.path,
    size: bounded.size,
    agent: chat?.provider ?? row.agent,
    tasks,
    projects,
    fallback: buildLocalTaskRuleDraft(
      localTaskRuleDraftTitle(
        chat?.title ?? row.title,
        conversation?.userMessages[0],
        chat?.provider ?? row.agent
      ),
      { tasks, projects, orcaProject }
    )
  }
}
