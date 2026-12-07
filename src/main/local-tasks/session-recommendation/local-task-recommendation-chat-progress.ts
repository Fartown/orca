import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { LocalTasksDatabase } from '../local-tasks-database'
import {
  findOpenLocalTaskRecommendation,
  transitionLocalTaskRecommendation
} from './local-task-recommendation-store'

export const LOCAL_TASK_PROGRESS_MAX = 500

/**
 * A chat's reply reaches its record after the turn is reported finished, so the row takes its last
 * words from the record change that carries them (Fartown/orca#203).
 */
export function noteLocalTaskChatReply(
  db: LocalTasksDatabase,
  sessionId: string,
  reply: string | null | undefined,
  now: number
): void {
  const text = reply?.trim().slice(0, LOCAL_TASK_PROGRESS_MAX)
  if (!text || db.readOnly) {
    return
  }
  const row = findOpenLocalTaskRecommendation(db, { hostId: LOCAL_EXECUTION_HOST_ID, sessionId })
  if (!row || row.surface !== 'chat' || row.progressText === text) {
    return
  }
  transitionLocalTaskRecommendation(
    db,
    row.id,
    [row.state],
    row.state,
    { progressText: text, progressAt: now },
    now
  )
}
