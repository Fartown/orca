import type { LocalTaskRecommendation } from '../../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'

/** A fresh list; a row this window already holds at a newer revision keeps that revision. */
export function mergeLocalTaskRecommendationRows(
  current: readonly LocalTaskRecommendation[],
  incoming: readonly LocalTaskRecommendation[]
): LocalTaskRecommendation[] {
  const previous = new Map(current.map((row) => [row.id, row]))
  return incoming.map((row) => {
    const held = previous.get(row.id)
    return held && held.revision > row.revision ? held : row
  })
}

/** One row from a write's own answer; null when the held row is already newer. */
export function upsertLocalTaskRecommendationRow(
  current: readonly LocalTaskRecommendation[],
  row: LocalTaskRecommendation
): LocalTaskRecommendation[] | null {
  const at = current.findIndex((candidate) => candidate.id === row.id)
  if (at === -1) {
    return [...current, row]
  }
  return (current[at]?.revision ?? 0) > row.revision ? null : current.with(at, row)
}
