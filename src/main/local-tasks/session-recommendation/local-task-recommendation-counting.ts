import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { appendLocalTaskTurnNote } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-rule-draft'
import type { NewTaskDraft } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { findSessionConflict } from '../local-task-link-rows'
import {
  toLocalTaskRecommendation,
  type LocalTaskRecommendationRow
} from './local-task-recommendation-rows'
import type { LocalTaskRecommendationRequest } from './local-task-recommendation-service'
import { LOCAL_TASK_PROGRESS_MAX } from './local-task-recommendation-chat-progress'
import { reopenLocalTaskRecommendationSession } from './local-task-recommendation-session-end'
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
  if (!row) {
    return reopenLocalTaskRecommendationSession(db, session, now)
  }
  if (!session.providerSessionId || row.providerSessionId === session.providerSessionId) {
    return row
  }
  if (row.providerSessionId !== null) {
    // Why `exited`: the agent session that held this pane is over, and its draft stays to answer.
    transitionLocalTaskRecommendation(
      db,
      row.id,
      [row.state],
      row.state,
      { closedAt: now, endedReason: 'exited' },
      now
    )
    return reopenLocalTaskRecommendationSession(db, session, now)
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

/** What one finished turn shows of its session, read before the write that counts it. */
export type LocalTaskRecommendationTurn = {
  /** True for a session that began before the host watched it: it gets no automatic analysis. */
  preexisting: boolean
  /** The session's name now; null leaves the stored one. */
  title: string | null
  /** The draft a row without one takes; null when the library has nowhere to put a task. */
  rule: NewTaskDraft | null
  prompt?: string | null
  reply?: string | null
  /** Where the session runs, when this turn showed it; undefined leaves what is stored. */
  place?: { branch?: string | null; cwd?: string | null; transcriptPath?: string | null }
}

/** What a finished turn leaves on its row besides the count: the last words and where it runs. */
function turnFacts(turn: LocalTaskRecommendationTurn, now: number) {
  const reply = turn.reply?.trim()
  return {
    ...(reply ? { progressText: reply.slice(0, LOCAL_TASK_PROGRESS_MAX), progressAt: now } : {}),
    ...(turn.place?.branch ? { branch: turn.place.branch } : {}),
    ...(turn.place?.cwd ? { cwd: turn.place.cwd } : {}),
    ...(turn.place?.transcriptPath ? { transcriptPath: turn.place.transcriptPath } : {})
  }
}

/** True while the row's draft is still the session's own, so a rename follows through. */
function followsTitle(row: LocalTaskRecommendationRow): boolean {
  return (
    row.draftSource === 'rule' && row.draft?.kind === 'new' && !row.editedFields.includes('title')
  )
}

/** A row no one drafted for (a v9 `counting`, `preexisting` or failed row) takes the rule draft. */
function lacksDraft(row: LocalTaskRecommendationRow): boolean {
  return (
    row.draft === null &&
    row.state !== 'linked' &&
    row.state !== 'analyzing' &&
    row.meta?.declined !== true
  )
}

/** Whether the session's next turn needs a rule draft read for it. */
export function needsLocalTaskRuleDraft(
  db: LocalTasksDatabase,
  session: LocalTaskRecommendationCountedSession
): boolean {
  const row = findOpenLocalTaskRecommendation(db, claimOf(session))
  return !row || lacksDraft(row) || row.providerSessionId !== session.providerSessionId
}

/**
 * Counts one finished turn. A new session gets a `pending` row holding the rule draft at once;
 * its second turn spends the one automatic analysis, which only rewrites that draft. Returns the
 * analysis to run, if this turn started one.
 */
export function countLocalTaskRecommendationTurn(
  db: LocalTasksDatabase,
  session: LocalTaskRecommendationCountedSession,
  turn: LocalTaskRecommendationTurn,
  now: number
): LocalTaskRecommendationRequest | null {
  return db.transaction(() => {
    const row = currentLocalTaskRecommendationRow(db, session, now)
    const noted = appendLocalTaskTurnNote(row?.turnNotes ?? [], turn.prompt, turn.reply)
    if (!row) {
      if (!turn.rule) {
        return null
      }
      insertLocalTaskRecommendation(
        db,
        {
          session: { hostId: LOCAL_EXECUTION_HOST_ID, ...session },
          state: 'pending',
          origin: 'auto',
          providerSessionId: session.providerSessionId,
          agent: session.agent,
          turns: 1,
          autoUsed: turn.preexisting,
          draft: turn.rule,
          draftSource: 'rule',
          title: turn.title,
          turnNotes: noted,
          ...turnFacts(turn, now)
        },
        now
      )
      return null
    }
    if (row.state === 'linked') {
      return null
    }
    const title = turn.title ?? row.title
    const adopts = lacksDraft(row) && turn.rule !== null
    const draft = adopts
      ? turn.rule
      : followsTitle(row) && row.draft?.kind === 'new' && title && title !== row.draft.task.title
        ? { ...row.draft, task: { ...row.draft.task, title } }
        : undefined
    const turns = row.turns + 1
    const state = adopts ? 'pending' : row.state
    const analyzes =
      state === 'pending' &&
      !row.autoUsed &&
      !turn.preexisting &&
      (adopts || row.draftSource === 'rule') &&
      turns >= AUTO_ANALYSIS_TURN
    const moved = transitionLocalTaskRecommendation(
      db,
      row.id,
      [row.state],
      state,
      {
        turns,
        title,
        turnNotes: noted,
        ...turnFacts(turn, now),
        ...(draft ? { draft } : {}),
        ...(adopts ? { draftSource: 'rule', failure: null } : {}),
        // Why: a row adopted from before the feature had its one automatic analysis or never gets it.
        ...(adopts && row.state !== 'counting' ? { autoUsed: true } : {}),
        ...(analyzes ? { autoUsed: true, generation: row.generation + 1 } : {})
      },
      now
    )
    return analyzes && moved.ok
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
 * Sessions already open when the host starts watching: each without a draft takes the rule draft
 * and no automatic analysis, so nothing that began before the feature is filed unasked.
 */
export function draftLocalTaskRecommendationsForOpenSessions(
  db: LocalTasksDatabase,
  sessions: readonly (LocalTaskRecommendationCountedSession & {
    title: string | null
    rule: NewTaskDraft | null
  })[],
  selfInstallationId: string | null,
  now: number
): number {
  return db.transaction(() => {
    let drafted = 0
    for (const { title, rule, ...session } of sessions) {
      if (!rule || isLocalTaskSessionLinked(db, session, selfInstallationId)) {
        continue
      }
      const row =
        findOpenLocalTaskRecommendation(db, claimOf(session)) ??
        reopenLocalTaskRecommendationSession(db, session, now)
      if (!row) {
        insertLocalTaskRecommendation(
          db,
          {
            session: { hostId: LOCAL_EXECUTION_HOST_ID, ...session },
            state: 'pending',
            origin: 'auto',
            providerSessionId: session.providerSessionId,
            agent: session.agent,
            autoUsed: true,
            draft: rule,
            draftSource: 'rule',
            title
          },
          now
        )
      } else if (lacksDraft(row)) {
        transitionLocalTaskRecommendation(
          db,
          row.id,
          [row.state],
          'pending',
          { draft: rule, draftSource: 'rule', title, failure: null, autoUsed: true },
          now
        )
      } else {
        continue
      }
      drafted += 1
    }
    return drafted
  })
}
