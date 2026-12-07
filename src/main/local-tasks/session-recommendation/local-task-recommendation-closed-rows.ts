import type { LocalTasksDatabase } from '../local-tasks-database'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'
import {
  readLocalTaskRecommendation,
  readLocalTaskRecommendationRows
} from './local-task-recommendation-store'

const TABLE = 'local_task_session_recommendations'
const CLOSED_DRAFTS_LISTED = 200

/** The newest closed row of one agent session (terminal) or chat, for taking it up again. */
export function readClosedLocalTaskRecommendation(
  db: LocalTasksDatabase,
  hostId: string,
  session: { providerSessionId: string | null; sessionId: string | null }
): LocalTaskRecommendationRow | null {
  const [column, value] = session.sessionId
    ? ['session_id', session.sessionId]
    : ['provider_session_id', session.providerSessionId]
  return value
    ? (readLocalTaskRecommendationRows(
        db,
        `host_id = ? AND ${column} = ? AND closed_at IS NOT NULL
           AND state IN ('pending', 'entry', 'linked') ORDER BY closed_at DESC LIMIT 1`,
        hostId,
        value
      )[0] ?? null)
    : null
}

/** Puts a closed row back in a pane; the caller has checked nothing open holds that pane. */
export function reopenLocalTaskRecommendationRow(
  db: LocalTasksDatabase,
  id: string,
  place: { paneKey: string | null; worktreeId: string },
  now: number
): LocalTaskRecommendationRow | null {
  db.prepare(
    `UPDATE ${TABLE} SET closed_at = NULL, ended_reason = NULL, pane_key = COALESCE(?, pane_key),
       worktree_id = ?, updated_at = ?, revision = revision + 1
     WHERE id = ? AND closed_at IS NOT NULL`
  ).run(place.paneKey, place.worktreeId, now, id)
  db.touch('recommendations')
  return readLocalTaskRecommendation(db, id)
}

/** Drafts of ended sessions nobody answered yet, newest first. */
export function listClosedLocalTaskRecommendationDrafts(
  db: LocalTasksDatabase
): LocalTaskRecommendationRow[] {
  return readLocalTaskRecommendationRows(
    db,
    `closed_at IS NOT NULL AND ended_reason IS NOT NULL AND state = 'pending'
       AND draft_json IS NOT NULL ORDER BY closed_at DESC LIMIT ${CLOSED_DRAFTS_LISTED}`
  )
}
