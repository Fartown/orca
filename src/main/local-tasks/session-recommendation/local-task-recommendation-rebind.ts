import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { LocalTaskRecommendationSourceExpectation } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksDatabase } from '../local-tasks-database'
import {
  findOpenLocalTaskRecommendation,
  readLocalTaskRecommendation
} from './local-task-recommendation-store'

/** A new session on its way to carry on an ended one; its draft moves there when it appears. */
export type LocalTaskRecommendationExpectedContinuation =
  LocalTaskRecommendationSourceExpectation & {
    recommendationId: string
  }

const TABLE = 'local_task_session_recommendations'

/** The new session a draft moves to: a terminal pane with its agent's id, or a chat. */
export type LocalTaskRecommendationRebindTarget = {
  worktreeId: string
  surface: 'terminal' | 'chat'
  paneKey?: string | null
  sessionId?: string | null
  providerSessionId: string | null
  agent: string | null
}

/** True while `id` is the unanswered draft of an ended session of this host. */
export function isLocalTaskRecommendationRebindable(
  db: LocalTasksDatabase,
  id: string,
  expectedRevision?: number
): boolean {
  const row = readLocalTaskRecommendation(db, id)
  return (
    row !== null &&
    row.hostId === LOCAL_EXECUTION_HOST_ID &&
    row.closedAt !== null &&
    row.state === 'pending' &&
    (expectedRevision === undefined || row.revision === expectedRevision)
  )
}

/**
 * Moves the draft of an ended session that cannot be resumed onto the new session opened to carry
 * on its work (Fartown/orca#203), so that session's turns count on this draft instead of making a
 * second one. False when the draft was answered meanwhile or the new session already has a row.
 */
export function rebindLocalTaskRecommendation(
  db: LocalTasksDatabase,
  id: string,
  target: LocalTaskRecommendationRebindTarget,
  now: number
): boolean {
  if (db.readOnly) {
    return false
  }
  return db.transaction(() => {
    const paneKey = target.paneKey ?? null
    const sessionId = target.sessionId ?? null
    const row = readLocalTaskRecommendation(db, id)
    if (
      !row ||
      !isLocalTaskRecommendationRebindable(db, id) ||
      findOpenLocalTaskRecommendation(db, { hostId: LOCAL_EXECUTION_HOST_ID, paneKey, sessionId })
    ) {
      return false
    }
    // Why held: the new session is named after its opening words, not after the work.
    const edited = row.editedFields.includes('title')
      ? row.editedFields
      : [...row.editedFields, 'title']
    // Why cwd and transcript cleared: they named the ended session; the new one reports its own.
    db.prepare(
      `UPDATE ${TABLE} SET closed_at = NULL, ended_reason = NULL, surface = ?, pane_key = ?,
         session_id = ?, worktree_id = ?, provider_session_id = ?, agent = ?, cwd = NULL,
         transcript_path = NULL, edited_json = ?, updated_at = ?, revision = revision + 1
       WHERE id = ?`
    ).run(
      target.surface,
      paneKey,
      sessionId,
      target.worktreeId,
      target.providerSessionId,
      target.agent,
      JSON.stringify(edited),
      now,
      id
    )
    db.touch('recommendations')
    console.info('[local-tasks:recommend]', id, paneKey ?? sessionId, 'moved to a new session')
    return true
  })
}
