import {
  SELF_LOCAL_TASK_ENDPOINT,
  localTaskEndpointForHost,
  type LocalTaskEndpointKey
} from './local-task-endpoints'
export {
  suggestLocalTaskPrefix,
  takenLocalTaskPrefixes
} from '../../../shared/local-tasks/local-task-prefix-suggestion'
export {
  recommendLocalTaskProjects,
  type LocalTaskProjectRecommendation
} from '../../../shared/local-tasks/local-task-project-recommendations'

/**
 * The library a new task project for this Orca project goes to, chosen by the hosts the project is
 * on and never by the focused server: this app's own when it serves one of them (this machine or
 * an SSH target it dials), since that library needs no connection; else the first paired server in
 * catalog order whose library is connected and writable.
 */
export function localTaskEndpointForOrcaProject(
  hostIds: readonly string[],
  writable: (endpoint: LocalTaskEndpointKey) => boolean
): LocalTaskEndpointKey | null {
  const endpoints = hostIds
    .map(localTaskEndpointForHost)
    .filter((endpoint): endpoint is LocalTaskEndpointKey => endpoint !== null && writable(endpoint))
  return endpoints.includes(SELF_LOCAL_TASK_ENDPOINT)
    ? SELF_LOCAL_TASK_ENDPOINT
    : (endpoints[0] ?? null)
}
