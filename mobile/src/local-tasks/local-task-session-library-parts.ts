import type {
  LocalTaskLinks,
  LocalTaskProgressSnapshot
} from '../../../src/shared/local-tasks/local-task-link-types'
import type {
  LocalTask,
  LocalTaskChangeScope,
  LocalTaskProject
} from '../../../src/shared/local-tasks/local-task-types'
import type { LocalTaskRecommendation } from '../../../src/shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksApi } from './local-tasks-api'

/** What session screens show of one library; each part stays null until it is first read. */
export type LocalTaskSessionLibraryData = {
  links: LocalTaskLinks | null
  tasks: LocalTask[] | null
  progress: LocalTaskProgressSnapshot | null
  /** For which tasks are finished; the strip names its task without it. */
  projects: LocalTaskProject[] | null
  /** Stays null on a host without session recommendations, which then shows none. */
  recommendations: LocalTaskRecommendation[] | null
}

export type LocalTaskSessionLibraryPart = keyof LocalTaskSessionLibraryData

export const ALL_LOCAL_TASK_SESSION_PARTS: readonly LocalTaskSessionLibraryPart[] = [
  'links',
  'tasks',
  'progress',
  'projects',
  'recommendations'
]

export const EMPTY_LOCAL_TASK_SESSION_DATA: LocalTaskSessionLibraryData = {
  links: null,
  tasks: null,
  progress: null,
  projects: null,
  recommendations: null
}

// Why progress only on `attention`: a "Needs you" change does not touch the tasks the strip names.
const SCOPE_OF: Record<LocalTaskSessionLibraryPart, LocalTaskChangeScope> = {
  links: 'links',
  tasks: 'tasks',
  progress: 'attention',
  projects: 'projects',
  recommendations: 'recommendations'
}

export function localTaskSessionPartsFor(
  scopes: readonly LocalTaskChangeScope[]
): LocalTaskSessionLibraryPart[] {
  return ALL_LOCAL_TASK_SESSION_PARTS.filter((part) => scopes.includes(SCOPE_OF[part]))
}

type PartReaders = {
  [P in LocalTaskSessionLibraryPart]: (
    api: LocalTasksApi
  ) => Promise<LocalTaskSessionLibraryData[P]>
}

export const LOCAL_TASK_SESSION_PART_READERS: PartReaders = {
  links: (api) => api.links(),
  tasks: (api) => api.tasks(),
  progress: (api) => api.progress(),
  projects: (api) => api.projects(),
  recommendations: (api) => api.recommendations().then((reply) => reply.recommendations)
}
