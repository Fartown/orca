import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { findSessionConflict } from '../local-task-link-rows'
import {
  toLocalTaskRecommendation,
  type LocalTaskRecommendationRow
} from './local-task-recommendation-rows'
import type { LocalTaskRecommendationRequest } from './local-task-recommendation-service'
import {
  findOpenLocalTaskRecommendation,
  insertLocalTaskRecommendation,
  transitionLocalTaskRecommendation
} from './local-task-recommendation-store'

/** The turn that starts the one automatic analysis of a session. */
const AUTO_ANALYSIS_TURN = 2

/** One of this host's own sessions; terminals are keyed by pane, chats by session id. */
export type LocalTaskRecommendationCountedSession = {
  worktreeId: string
  surface: 'terminal' | 'chat'
  paneKey?: string
  sessionId?: string
  providerSessionId: string | null
  agent: string | null
}

function claimOf(session: Pick<LocalTaskRecommendationCountedSession, 'paneKey' | 'sessionId'>) {
  return {
    hostId: LOCAL_EXECUTION_HOST_ID,
    paneKey: session.paneKey ?? null,
    sessionId: session.sessionId ?? null
  }
}

/** A session already filed under a task needs no recommendation. */
export function isLocalTaskSessionLinked(
  db: LocalTasksDatabase,
  session: Pick<LocalTaskRecommendationCountedSession, 'paneKey' | 'sessionId'>,
  selfInstallationId: string | null
): boolean {
  return findSessionConflict(db, claimOf(session), null, selfInstallationId) !== null
}

/** The task-library dispatcher's own conversation is no work to file. */
export function isLocalTaskDispatcherPane(db: LocalTasksDatabase, paneKey: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 AS hit FROM local_task_conversations WHERE pane_key = ?').get(paneKey)
  )
}

/**
 * The session's open row, after closing one that belongs to an earlier agent session in the same
 * pane (`/clear`). A row a source match made before the agent reported its id adopts that id.
 */
export function currentLocalTaskRecommendationRow(
  db: LocalTasksDatabase,
  session: LocalTaskRecommendationCountedSession,
  now: number
): LocalTaskRecommendationRow | null {
  const row = findOpenLocalTaskRecommendation(db, claimOf(session))
  if (!row || !session.providerSessionId || row.providerSessionId === session.providerSessionId) {
    return row
  }
  if (row.providerSessionId !== null) {
    transitionLocalTaskRecommendation(db, row.id, [row.state], row.state, { closedAt: now }, now)
    return null
  }
  const adopted = transitionLocalTaskRecommendation(
    db,
    row.id,
    [row.state],
    row.state,
    { providerSessionId: session.providerSessionId, agent: row.agent ?? session.agent },
    now
  )
  return adopted.ok ? adopted.row : null
}

/**
 * Counts one finished turn. A new session starts `counting` (or `preexisting`, which never
 * counts); its second turn moves it to `analyzing` and spends the one automatic analysis.
 * Returns the analysis to run, if this turn started one.
 */
export function countLocalTaskRecommendationTurn(
  db: LocalTasksDatabase,
  session: LocalTaskRecommendationCountedSession,
  preexisting: boolean,
  now: number
): LocalTaskRecommendationRequest | null {
  return db.transaction(() => {
    const row = currentLocalTaskRecommendationRow(db, session, now)
    if (!row) {
      insertLocalTaskRecommendation(
        db,
        {
          session: { hostId: LOCAL_EXECUTION_HOST_ID, ...session },
          state: preexisting ? 'preexisting' : 'counting',
          origin: 'auto',
          providerSessionId: session.providerSessionId,
          agent: session.agent,
          turns: preexisting ? 0 : 1
        },
        now
      )
      return null
    }
    if (row.state !== 'counting' || row.autoUsed) {
      return null
    }
    const turns = row.turns + 1
    if (turns < AUTO_ANALYSIS_TURN) {
      transitionLocalTaskRecommendation(db, row.id, ['counting'], 'counting', { turns }, now)
      return null
    }
    const moved = transitionLocalTaskRecommendation(
      db,
      row.id,
      ['counting'],
      'analyzing',
      { turns, autoUsed: true, generation: row.generation + 1, failure: null },
      now
    )
    return moved.ok
      ? {
          id: moved.row.id,
          generation: moved.row.generation,
          session: toLocalTaskRecommendation(moved.row).session,
          linked: false
        }
      : null
  })
}

/**
 * First time the host watches sessions: every terminal agent already open is `preexisting`, so
 * turning the feature on files no session that began before it.
 */
export function markLocalTaskRecommendationsPreexisting(
  db: LocalTasksDatabase,
  sessions: readonly LocalTaskRecommendationCountedSession[],
  selfInstallationId: string | null,
  now: number
): number {
  return db.transaction(() => {
    let marked = 0
    for (const session of sessions) {
      if (
        findOpenLocalTaskRecommendation(db, claimOf(session)) ||
        isLocalTaskSessionLinked(db, session, selfInstallationId)
      ) {
        continue
      }
      insertLocalTaskRecommendation(
        db,
        {
          session: { hostId: LOCAL_EXECUTION_HOST_ID, ...session },
          state: 'preexisting',
          origin: 'auto',
          providerSessionId: session.providerSessionId,
          agent: session.agent
        },
        now
      )
      marked += 1
    }
    return marked
  })
}
