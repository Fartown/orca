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

type Held = { recommendations: LocalTaskRecommendation[]; closedDrafts: LocalTaskRecommendation[] }

const ended = (row: LocalTaskRecommendation): boolean => (row.closedAt ?? null) !== null

/** A fresh list split into the rows that hold a pane and the drafts of ended sessions. */
export function splitLocalTaskRecommendationRows(
  current: Held,
  incoming: readonly LocalTaskRecommendation[]
): Held {
  const merged = mergeLocalTaskRecommendationRows(
    [...current.recommendations, ...current.closedDrafts],
    incoming
  )
  return {
    recommendations: merged.filter((row) => !ended(row)),
    closedDrafts: merged.filter((row) => ended(row) && row.state === 'pending')
  }
}

/** One written row, put where it belongs now; null when nothing held changes. */
export function placeLocalTaskRecommendationRow(
  current: Held,
  row: LocalTaskRecommendation
): Held | null {
  const held = [...current.recommendations, ...current.closedDrafts].find(
    (candidate) => candidate.id === row.id
  )
  if (held && held.revision > row.revision) {
    return null
  }
  const without = (rows: LocalTaskRecommendation[]) =>
    rows.filter((candidate) => candidate.id !== row.id)
  if (!ended(row)) {
    return {
      recommendations:
        upsertLocalTaskRecommendationRow(current.recommendations, row) ?? current.recommendations,
      closedDrafts: without(current.closedDrafts)
    }
  }
  return {
    recommendations: without(current.recommendations),
    closedDrafts:
      row.state === 'pending'
        ? (upsertLocalTaskRecommendationRow(current.closedDrafts, row) ?? current.closedDrafts)
        : without(current.closedDrafts)
  }
}
