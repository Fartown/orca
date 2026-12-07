import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { LocalTasksDatabase } from '../local-tasks-database'
import type {
  LocalTaskRecommendationEndedReason,
  LocalTaskRecommendationRow
} from './local-task-recommendation-rows'
import {
  readClosedLocalTaskRecommendation,
  reopenLocalTaskRecommendationRow
} from './local-task-recommendation-closed-rows'
import {
  findOpenLocalTaskRecommendation,
  transitionLocalTaskRecommendation
} from './local-task-recommendation-store'

const LOG = '[local-tasks:recommend]'

type SessionClaim = { paneKey?: string | null; sessionId?: string | null }

/**
 * The session ended: its row stops holding the pane and keeps its draft for the list of drafts
 * still to answer (Fartown/orca#203). An analysis still running for it is dropped.
 */
export function closeLocalTaskRecommendationSession(
  db: LocalTasksDatabase,
  claim: SessionClaim,
  reason: LocalTaskRecommendationEndedReason,
  now: number
): boolean {
  if (db.readOnly) {
    return false
  }
  return db.transaction(() => {
    const row = findOpenLocalTaskRecommendation(db, { hostId: LOCAL_EXECUTION_HOST_ID, ...claim })
    if (!row) {
      return false
    }
    const analyzing = row.state === 'analyzing'
    const moved = transitionLocalTaskRecommendation(
      db,
      row.id,
      [row.state],
      analyzing ? (row.draft ? 'pending' : 'entry') : row.state,
      {
        closedAt: now,
        endedReason: reason,
        ...(analyzing ? { generation: row.generation + 1 } : {})
      },
      now
    )
    if (moved.ok) {
      console.info(LOG, row.id, row.paneKey ?? row.sessionId, `closed (${reason})`)
    }
    return moved.ok
  })
}

/**
 * The same agent session is back (resumed in a new pane, or a status row that was only withdrawn):
 * its closed row takes the place it runs in now. Null when it never had one or the place is held.
 */
export function reopenLocalTaskRecommendationSession(
  db: LocalTasksDatabase,
  session: SessionClaim & { worktreeId: string; providerSessionId: string | null },
  now: number
): LocalTaskRecommendationRow | null {
  const closed = readClosedLocalTaskRecommendation(db, LOCAL_EXECUTION_HOST_ID, {
    providerSessionId: session.paneKey ? session.providerSessionId : null,
    sessionId: session.sessionId ?? null
  })
  if (!closed) {
    return null
  }
  const row = reopenLocalTaskRecommendationRow(
    db,
    closed.id,
    { paneKey: session.paneKey ?? null, worktreeId: session.worktreeId },
    now
  )
  if (row) {
    console.info(LOG, row.id, row.paneKey ?? row.sessionId, 'reopened')
  }
  return row
}

/**
 * A pane Orca launched to resume an agent session whose agent then reports a new id: the old
 * session's closed row moves to the pane and takes the new id, instead of a second draft.
 */
export function adoptResumedLocalTaskRecommendation(
  db: LocalTasksDatabase,
  session: { paneKey?: string; worktreeId: string; providerSessionId: string | null },
  resumedFrom: string,
  now: number
): void {
  if (!session.paneKey || !session.providerSessionId || resumedFrom === session.providerSessionId) {
    return
  }
  db.transaction(() => {
    const claim = { hostId: LOCAL_EXECUTION_HOST_ID, paneKey: session.paneKey }
    if (findOpenLocalTaskRecommendation(db, claim)) {
      return
    }
    const row = reopenLocalTaskRecommendationSession(
      db,
      { ...session, providerSessionId: resumedFrom },
      now
    )
    if (row) {
      transitionLocalTaskRecommendation(
        db,
        row.id,
        [row.state],
        row.state,
        { providerSessionId: session.providerSessionId },
        now
      )
    }
  })
}
