import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { buildLocalTaskIndex, localTaskCategory, type LocalTaskIndex } from '../local-task-grouping'
import { localTaskRecommendParentCandidates } from '../local-task-hierarchy'
import { isTerminalLocalTaskCategory } from '../local-task-model'
import { suggestLocalTaskPrefix, takenLocalTaskPrefixes } from '../local-task-prefix-suggestion'
import { localTaskAncestors } from '../local-task-tree'
import type { LocalTask, LocalTaskProject } from '../local-task-types'
import type { LocalTaskRecommendationFailureCode } from './local-task-recommendation-failures'
import { RecommendationDraft, type NewTaskDraft } from './local-task-recommendation-schemas'

export {
  LOCAL_TASK_RECOMMENDATION_FAILURE_CODES,
  type LocalTaskRecommendationFailureCode
} from './local-task-recommendation-failures'

const TITLE_MAX = 80
const DESCRIPTION_MAX = 600
const REASON_MAX = 120
const CANDIDATES_MAX = 3
// Why: a reply this long is not the one small object the prompt asks for.
const RAW_MAX = 32_000

const ModelOutput = lazyZodSchema(() =>
  z.object({
    decision: z.enum(['new', 'existing', 'choose', 'none']),
    title: z.string().nullish(),
    description: z.string().nullish(),
    parentRef: z.string().nullish(),
    taskRef: z.string().nullish(),
    candidateRefs: z.array(z.string()).nullish(),
    reason: z.string().nullish()
  })
)

/** What the prompt offered: the only tasks and projects a recommendation may name. */
export type LocalTaskRecommendationOutputScope = {
  /** Refs listed as candidates; any other ref the model writes is dropped. */
  offeredRefs: readonly string[]
  tasks: readonly LocalTask[]
  projects: readonly LocalTaskProject[]
  /** The Orca project the session's workspace belongs to, when it belongs to one. */
  orcaProject: { id: string; name: string } | null
}

export type LocalTaskRecommendationOutcome =
  | { kind: 'draft'; draft: RecommendationDraft }
  /** A question or a chat: nothing to track. */
  | { kind: 'none'; reason: string }
  | {
      kind: 'failed'
      code: Extract<LocalTaskRecommendationFailureCode, 'invalid_output' | 'no_project'>
    }

const INVALID: LocalTaskRecommendationOutcome = { kind: 'failed', code: 'invalid_output' }

function cut(text: string | null | undefined, max: number): string {
  const chars = Array.from((text ?? '').trim())
  return chars.length > max ? chars.slice(0, max).join('').trimEnd() : chars.join('')
}

function extractJson(raw: string): unknown {
  const fenced = /```[a-z]*\s*([\s\S]*?)```/i.exec(raw)
  const body = fenced ? fenced[1] : raw
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start === -1 || end < start) {
    return undefined
  }
  try {
    return JSON.parse(body.slice(start, end + 1))
  } catch {
    return undefined
  }
}

function lastActivity(project: LocalTaskProject, tasks: readonly LocalTask[]): number {
  return tasks.reduce(
    (latest, task) =>
      task.projectId === project.id
        ? Math.max(latest, task.updatedAt, task.latestProgress?.at ?? 0)
        : latest,
    project.updatedAt
  )
}

function mostRecent(projects: readonly LocalTaskProject[], tasks: readonly LocalTask[]) {
  return projects.reduce((best, project) =>
    lastActivity(project, tasks) > lastActivity(best, tasks) ? project : best
  )
}

type ProjectChoice = Pick<NewTaskDraft, 'projectId' | 'newProject'>

/** Step 5: the anchor task's project, the repo's project, a new one for the repo, or none. */
export function chooseLocalTaskRecommendationProject(
  scope: LocalTaskRecommendationOutputScope,
  anchorProjectId: string | null
): ProjectChoice | null {
  const { projects, tasks, orcaProject } = scope
  if (anchorProjectId && projects.some((project) => project.id === anchorProjectId)) {
    return { projectId: anchorProjectId }
  }
  const bound = orcaProject
    ? projects.filter((project) => project.repos.includes(orcaProject.id))
    : []
  if (bound.length > 0) {
    return { projectId: mostRecent(bound, tasks).id }
  }
  if (orcaProject) {
    const name = cut(orcaProject.name, 80) || cut(orcaProject.id, 80)
    return {
      projectId: null,
      newProject: {
        name,
        // Why not the model's: prefixes follow the library's own rule and must be free.
        prefix: suggestLocalTaskPrefix(name, takenLocalTaskPrefixes(projects)),
        repoId: orcaProject.id
      }
    }
  }
  return projects.length > 0 ? { projectId: mostRecent(projects, tasks).id } : null
}

/** Step 4: the task itself or its nearest ancestor a new child may sit under (≤ level 3). */
function recommendParent(
  task: LocalTask | null,
  projectId: string | null,
  scope: LocalTaskRecommendationOutputScope,
  index: LocalTaskIndex
): string | null {
  if (!task || task.projectId !== projectId) {
    return null
  }
  const allowed = new Set(
    localTaskRecommendParentCandidates(null, projectId, scope.tasks, index).map((t) => t.id)
  )
  return (
    [task, ...localTaskAncestors(task, index.tasksById)].find((at) => allowed.has(at.id))?.id ??
    null
  )
}

/**
 * Turns a model reply into a draft that names only offered, unfinished tasks of the library, a
 * parent no deeper than level 2 in the draft's own project, and a project that exists or is new
 * for the session's repo. Anything else is dropped or answered as a failure (section 5.6.4).
 */
export function parseLocalTaskRecommendationOutput(
  raw: string,
  scope: LocalTaskRecommendationOutputScope
): LocalTaskRecommendationOutcome {
  if (raw.length > RAW_MAX) {
    return INVALID
  }
  const parsed = ModelOutput.safeParse(extractJson(raw))
  if (!parsed.success) {
    return INVALID
  }
  const output = parsed.data
  const reason = cut(output.reason, REASON_MAX)
  if (output.decision === 'none') {
    return { kind: 'none', reason }
  }
  const index = buildLocalTaskIndex(scope.projects, scope.tasks)
  const offered = new Map<string, LocalTask>()
  for (const ref of scope.offeredRefs) {
    const task = scope.tasks.find((t) => t.ref.toUpperCase() === ref.trim().toUpperCase())
    const category = task ? localTaskCategory(task, index) : null
    if (task && category && !isTerminalLocalTaskCategory(category)) {
      offered.set(task.ref.toUpperCase(), task)
    }
  }
  const resolve = (ref: string | null | undefined) =>
    (ref && offered.get(ref.trim().toUpperCase())) || null
  const named =
    output.decision === 'existing'
      ? [resolve(output.taskRef)]
      : output.decision === 'choose'
        ? (output.candidateRefs ?? []).map(resolve)
        : []
  const targets: LocalTask[] = []
  for (const task of named) {
    if (task && targets.length < CANDIDATES_MAX && !targets.some((t) => t.id === task.id)) {
      targets.push(task)
    }
  }
  const parentTask = resolve(output.parentRef)
  const project = chooseLocalTaskRecommendationProject(
    scope,
    (targets[0] ?? parentTask)?.projectId ?? null
  )
  if (!project) {
    return { kind: 'failed', code: 'no_project' }
  }
  const title = cut(output.title, TITLE_MAX) || cut(targets[0]?.title, TITLE_MAX)
  if (!title) {
    return INVALID
  }
  // Why the target next: "make it a new task" from an existing one usually means its child.
  const parentId =
    recommendParent(parentTask, project.projectId, scope, index) ??
    recommendParent(targets.length === 1 ? targets[0] : null, project.projectId, scope, index)
  const fresh: NewTaskDraft = {
    kind: 'new',
    task: { title, description: cut(output.description, DESCRIPTION_MAX) },
    projectId: project.projectId,
    ...(project.newProject ? { newProject: project.newProject } : {}),
    parentId,
    reason
  }
  const draft: RecommendationDraft =
    targets.length === 0
      ? fresh
      : targets.length === 1
        ? { kind: 'existing', taskId: targets[0].id, reason, fallback: fresh }
        : { kind: 'choose', candidateIds: targets.map((t) => t.id), fallback: fresh, reason }
  const checked = RecommendationDraft.safeParse(draft)
  return checked.success ? { kind: 'draft', draft: checked.data } : INVALID
}
