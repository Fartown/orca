import type SyncDatabase from '../../sqlite/sync-database'
import { rowString } from '../local-tasks-sqlite-row'
import { LOCAL_TASK_RECOMMENDATION_V10_COLUMNS } from './local-task-recommendation-schema'

const TABLE = 'local_task_session_recommendations'

/**
 * v10 (Fartown/orca#203): adds the session's own facts to a v9 table. A draft a v9 row holds came
 * from an analysis; rows without one take the session's own draft on their next turn. Runs inside
 * the schema upgrade's transaction.
 */
export function upgradeRecommendationsToSessionDrafts(database: SyncDatabase): void {
  const existing = new Set(
    database
      .prepare(`PRAGMA table_info(${TABLE})`)
      .all()
      .map((row) => rowString(row, 'name'))
  )
  for (const column of LOCAL_TASK_RECOMMENDATION_V10_COLUMNS) {
    if (!existing.has(column.slice(0, column.indexOf(' ')))) {
      database.exec(`ALTER TABLE ${TABLE} ADD COLUMN ${column}`)
    }
  }
  database.exec(
    `UPDATE ${TABLE} SET draft_source = 'model'
     WHERE draft_json IS NOT NULL AND draft_source IS NULL`
  )
}
