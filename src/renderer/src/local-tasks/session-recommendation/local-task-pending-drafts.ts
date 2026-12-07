import type { LocalTaskRecommendation } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTaskEndpointKey } from '../local-task-endpoints'
import type { LocalTasksPartition } from '../local-tasks-partition'

const ARCHIVE_AFTER_MS = 14 * 24 * 60 * 60 * 1000

/** A draft still to answer, away from its pane: `closed` once its session ended. */
export type LocalTaskPendingDraft = {
  row: LocalTaskRecommendation
  endpoint: LocalTaskEndpointKey
  /** The library's Orca is out of contact, so whether the session still runs cannot be told. */
  unverifiable: boolean
}

export type LocalTaskPendingDraftGroups = {
  open: LocalTaskPendingDraft[]
  closed: LocalTaskPendingDraft[]
  /** Closed for two weeks or more; shown folded. */
  archived: LocalTaskPendingDraft[]
}

type Library = Pick<
  LocalTasksPartition,
  'endpoint' | 'recommendations' | 'closedDrafts' | 'inContact' | 'recommendationsSupported'
>

/** Every library's drafts nobody answered: those of running sessions, then of ended ones. */
export function groupLocalTaskPendingDrafts(
  partitions: readonly Library[],
  now: number
): LocalTaskPendingDraftGroups {
  const groups: LocalTaskPendingDraftGroups = { open: [], closed: [], archived: [] }
  for (const partition of partitions) {
    if (!partition.recommendationsSupported) {
      continue
    }
    const unverifiable = partition.inContact === false
    for (const row of partition.recommendations) {
      if (row.state === 'pending' && row.draft) {
        groups.open.push({ row, endpoint: partition.endpoint, unverifiable })
      }
    }
    for (const row of partition.closedDrafts) {
      const closedAt = row.closedAt ?? now
      const group = now - closedAt >= ARCHIVE_AFTER_MS ? groups.archived : groups.closed
      group.push({ row, endpoint: partition.endpoint, unverifiable })
    }
  }
  groups.open.sort((left, right) => right.row.updatedAt - left.row.updatedAt)
  const byClosed = (left: LocalTaskPendingDraft, right: LocalTaskPendingDraft): number =>
    (right.row.closedAt ?? 0) - (left.row.closedAt ?? 0)
  groups.closed.sort(byClosed)
  groups.archived.sort(byClosed)
  return groups
}

export function countLocalTaskPendingDrafts(partitions: readonly Library[]): number {
  return partitions.reduce(
    (total, partition) =>
      partition.recommendationsSupported
        ? total +
          partition.closedDrafts.length +
          partition.recommendations.filter((row) => row.state === 'pending' && row.draft).length
        : total,
    0
  )
}
