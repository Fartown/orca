import type { LocalTaskRecommendation } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import { localTaskRecommendationShownFailure } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-failures'
import { isLocalTaskAutoRecommendOn } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
import { localTaskEndpointForHost, type LocalTaskEndpointKey } from '../local-task-endpoints'
import { selectLocalTasksPartition, type LocalTasksDomainState } from '../local-tasks-domain-store'
import type { LocalTasksPartition } from '../local-tasks-partition'

/** A session as this client names it: its host, and its pane key or chat id. */
export type LocalTaskRecommendationPane = {
  hostId: string
  paneKey: string
  /** Set for a structured chat; its row is keyed by session, not pane. */
  sessionId?: string
}

type State = Pick<LocalTasksDomainState, 'partitions'>

/** The library a pane's recommendations live in, when that library offers them. */
export function selectLocalTaskRecommendationPartition(
  state: State,
  hostId: string
): LocalTasksPartition | null {
  const endpoint = localTaskEndpointForHost(hostId)
  const partition = endpoint ? selectLocalTasksPartition(state, endpoint) : undefined
  return partition?.recommendationsSupported ? partition : null
}

/** The open row for a pane: by chat id for a chat, by pane key for a terminal. */
export function selectLocalTaskRecommendationForPane(
  state: State,
  pane: LocalTaskRecommendationPane
): LocalTaskRecommendation | null {
  const partition = selectLocalTaskRecommendationPartition(state, pane.hostId)
  if (!partition) {
    return null
  }
  return (
    partition.recommendations.find(({ session }) =>
      session.hostId !== pane.hostId
        ? false
        : pane.sessionId
          ? session.sessionId === pane.sessionId
          : session.surface === 'terminal' && session.paneKey === pane.paneKey
    ) ?? null
  )
}

/** The library's own switch: its preference once read, else what its status reported. */
export function isLocalTaskLibraryAutoRecommendOn(
  partition: Pick<LocalTasksPartition, 'preferences' | 'autoRecommend'>
): boolean {
  const stored = partition.preferences.autoRecommend
  return stored !== undefined
    ? isLocalTaskAutoRecommendOn(stored)
    : (partition.autoRecommend ?? isLocalTaskAutoRecommendOn(null))
}

/** Whether a library holds any project; the host never recommends into an empty one. */
export function localTaskLibraryHasProjects(
  partition: Pick<LocalTasksPartition, 'projects' | 'projectCount'>
): boolean {
  return (
    partition.projects.length > 0 ||
    (typeof partition.projectCount === 'number' && partition.projectCount > 0)
  )
}

/**
 * What a pane's header shows for its row. With the switch off or no project, the bare entry
 * (生成任务) is left to the sidebar; analyses the user started, their results and failures stay.
 */
export function localTaskRecommendationChipShown(
  row: LocalTaskRecommendation,
  partition: Pick<
    LocalTasksPartition,
    'preferences' | 'autoRecommend' | 'projects' | 'projectCount'
  >
): boolean {
  if (row.state === 'linked' || row.state === 'counting') {
    return false
  }
  if (
    row.state === 'analyzing' ||
    row.state === 'pending' ||
    localTaskRecommendationShownFailure(row)
  ) {
    return true
  }
  return isLocalTaskLibraryAutoRecommendOn(partition) && localTaskLibraryHasProjects(partition)
}

/** Libraries whose recommendations and switch this window shows, in partition order. */
export function selectLocalTaskRecommendationEndpoints(state: State): LocalTaskEndpointKey[] {
  return state.partitions
    .filter((partition) => partition.recommendationsSupported)
    .map((partition) => partition.endpoint)
}

/** What an ended session came to, by its session link; null while it runs or has no summary. */
export function selectLocalTaskSessionSummary(state: State, linkId: string): string | null {
  for (const partition of state.partitions) {
    const found = partition.sessionSummaries.find((summary) => summary.linkId === linkId)
    if (found) {
      return found.text
    }
  }
  return null
}
