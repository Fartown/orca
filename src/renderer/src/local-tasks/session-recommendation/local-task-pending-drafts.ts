import {
  countLocalTaskPendingDrafts as countPendingDraftRows,
  groupLocalTaskPendingDrafts as groupPendingDraftEntries,
  type LocalTaskPendingDraftGroups as PendingDraftGroups
} from '../../../../shared/local-tasks/session-recommendation/local-task-pending-drafts'
import type { LocalTaskRecommendation } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTaskEndpointKey } from '../local-task-endpoints'
import type { LocalTasksPartition } from '../local-tasks-partition'

/** A draft still to answer, away from its pane: `closed` once its session ended. */
export type LocalTaskPendingDraft = {
  row: LocalTaskRecommendation
  endpoint: LocalTaskEndpointKey
  /** The library's Orca is out of contact, so whether the session still runs cannot be told. */
  unverifiable: boolean
}

export type LocalTaskPendingDraftGroups = PendingDraftGroups<LocalTaskPendingDraft>

type Library = Pick<
  LocalTasksPartition,
  'endpoint' | 'recommendations' | 'closedDrafts' | 'inContact' | 'recommendationsSupported'
>

/** Every library's drafts nobody answered: those of running sessions, then of ended ones. */
export function groupLocalTaskPendingDrafts(
  partitions: readonly Library[],
  now: number
): LocalTaskPendingDraftGroups {
  const supported = partitions.filter((partition) => partition.recommendationsSupported)
  const entries = (rows: (partition: Library) => readonly LocalTaskRecommendation[]) =>
    supported.flatMap((partition) =>
      rows(partition).map((row) => ({
        row,
        endpoint: partition.endpoint,
        unverifiable: partition.inContact === false
      }))
    )
  return groupPendingDraftEntries(
    entries((partition) => partition.recommendations),
    entries((partition) => partition.closedDrafts),
    now
  )
}

export function countLocalTaskPendingDrafts(partitions: readonly Library[]): number {
  return partitions.reduce(
    (total, partition) =>
      partition.recommendationsSupported
        ? total + countPendingDraftRows(partition.recommendations, partition.closedDrafts)
        : total,
    0
  )
}
