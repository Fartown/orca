import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type {
  LocalTaskSessionLinkSummary,
  LocalTaskSessionSummary
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksDatabase } from '../local-tasks-database'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'
import { readLocalTaskRecommendationRows } from './local-task-recommendation-store'

const TABLE = 'local_task_session_recommendations'
const RECENT_MS = 24 * 60 * 60 * 1000
const SWEEP = 20
const LISTED = 200

/**
 * This host's sessions that ended in the last day with turns their summary does not cover. A
 * one-turn session has nothing to sum up beyond its last reply.
 */
export function listLocalTaskRecommendationsWantingSummary(
  db: LocalTasksDatabase,
  now: number
): LocalTaskRecommendationRow[] {
  return readLocalTaskRecommendationRows(
    db,
    `host_id = ? AND closed_at IS NOT NULL AND closed_at > ? AND ended_reason IS NOT NULL
       AND state IN ('pending', 'linked') AND turns >= 2
       AND (summary_json IS NULL OR json_extract(summary_json, '$.turns') < turns)
     ORDER BY closed_at DESC LIMIT ${SWEEP}`,
    LOCAL_EXECUTION_HOST_ID,
    now - RECENT_MS
  )
}

/** Why no revision bump: a summary landing must not refuse the card a person has open. */
export function writeLocalTaskRecommendationSummary(
  db: LocalTasksDatabase,
  id: string,
  summary: LocalTaskSessionSummary
): void {
  db.transaction(() => {
    db.prepare(`UPDATE ${TABLE} SET summary_json = ? WHERE id = ? AND closed_at IS NOT NULL`).run(
      JSON.stringify(summary),
      id
    )
    db.touch('recommendations')
  })
}

/** Summaries of ended sessions already filed under a task, newest first. */
export function listLocalTaskSessionLinkSummaries(
  db: LocalTasksDatabase
): LocalTaskSessionLinkSummary[] {
  return readLocalTaskRecommendationRows(
    db,
    `state = 'linked' AND closed_at IS NOT NULL AND summary_json IS NOT NULL
       AND link_id IS NOT NULL AND task_id IS NOT NULL ORDER BY closed_at DESC LIMIT ${LISTED}`
  ).flatMap((row) =>
    row.summary && row.linkId && row.taskId
      ? [{ linkId: row.linkId, taskId: row.taskId, text: row.summary.text, at: row.summary.at }]
      : []
  )
}
