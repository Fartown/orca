import { randomUUID } from 'node:crypto'
import { toLocalTaskOwnedHostId } from '../../../shared/local-tasks/local-task-endpoint-ids'
import type { LocalTaskSessionLink } from '../../../shared/local-tasks/local-task-link-types'
import { localTaskSessionHostAliases } from '../../../shared/local-tasks/local-task-session-origin'
import type { LocalTaskResult } from '../../../shared/local-tasks/local-task-types'
import {
  LOCAL_TASK_RECOMMENDATION_STATES,
  type LocalTaskRecommendation,
  type LocalTaskRecommendationDismiss,
  type LocalTaskRecommendationEdit,
  type LocalTaskRecommendationOrigin,
  type LocalTaskRecommendationState
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksDatabase } from '../local-tasks-database'
import {
  recommendationPatchEntries,
  toLocalTaskRecommendation,
  toLocalTaskRecommendationRow,
  type LocalTaskRecommendationPatch,
  type LocalTaskRecommendationRow,
  type SqlValue
} from './local-task-recommendation-rows'

const TABLE = 'local_task_session_recommendations'
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000
const LOG = '[local-tasks:recommend]'

export function readLocalTaskRecommendationRows(
  db: LocalTasksDatabase,
  where: string,
  ...params: SqlValue[]
) {
  return db
    .prepare(`SELECT * FROM ${TABLE} WHERE ${where}`)
    .all(...params)
    .flatMap((row) => {
      const parsed = toLocalTaskRecommendationRow(row)
      return parsed ? [parsed] : []
    })
}

export function readLocalTaskRecommendation(
  db: LocalTasksDatabase,
  id: string
): LocalTaskRecommendationRow | null {
  return readLocalTaskRecommendationRows(db, 'id = ?', id)[0] ?? null
}

/** The session's open row; `hostId` is the library's own spelling. */
export function findOpenLocalTaskRecommendation(
  db: LocalTasksDatabase,
  session: { hostId: string; paneKey?: string | null; sessionId?: string | null }
): LocalTaskRecommendationRow | null {
  const open = 'host_id = ? AND closed_at IS NULL'
  return (
    (session.paneKey
      ? readLocalTaskRecommendationRows(
          db,
          `${open} AND pane_key = ?`,
          session.hostId,
          session.paneKey
        )[0]
      : undefined) ??
    (session.sessionId
      ? readLocalTaskRecommendationRows(
          db,
          `${open} AND session_id = ?`,
          session.hostId,
          session.sessionId
        )[0]
      : undefined) ??
    null
  )
}

/** What clients list: every open row but those still counting turns. */
export function listOpenLocalTaskRecommendations(
  db: LocalTasksDatabase
): LocalTaskRecommendationRow[] {
  return readLocalTaskRecommendationRows(
    db,
    "closed_at IS NULL AND state != 'counting' ORDER BY updated_at DESC"
  )
}

// Why: a row only counting turns is not listed, so changing it tells no client anything.
function touchIfShown(db: LocalTasksDatabase, ...states: LocalTaskRecommendationState[]): void {
  if (states.some((state) => state !== 'counting')) {
    db.touch('recommendations')
  }
}

export type LocalTaskRecommendationInsert = LocalTaskRecommendationPatch & {
  session: {
    hostId: string
    worktreeId: string
    surface: 'terminal' | 'chat'
    paneKey?: string | null
    sessionId?: string | null
  }
  state: LocalTaskRecommendationState
  origin: LocalTaskRecommendationOrigin
}

export function insertLocalTaskRecommendation(
  db: LocalTasksDatabase,
  input: LocalTaskRecommendationInsert,
  now: number
): LocalTaskRecommendationRow {
  const id = randomUUID()
  const { session } = input
  db.prepare(
    `INSERT INTO ${TABLE} (id, host_id, worktree_id, surface, pane_key, session_id, state, origin,
       turns, auto_used, generation, edited_json, created_at, updated_at, revision)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, '[]', ?, ?, 0)`
  ).run(
    id,
    session.hostId,
    session.worktreeId,
    session.surface,
    session.paneKey ?? null,
    session.sessionId ?? null,
    input.state,
    input.origin,
    now,
    now
  )
  writePatch(db, id, input)
  touchIfShown(db, input.state)
  console.info(LOG, id, session.paneKey ?? session.sessionId, `→ ${input.state}`)
  const row = readLocalTaskRecommendation(db, id)
  if (!row) {
    throw new Error('local tasks: inserted recommendation is missing')
  }
  return row
}

function writePatch(db: LocalTasksDatabase, id: string, patch: LocalTaskRecommendationPatch) {
  const entries = recommendationPatchEntries(patch)
  if (entries.length > 0) {
    db.prepare(
      `UPDATE ${TABLE} SET ${entries.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ?`
    ).run(...entries.map(([, value]) => value), id)
  }
}

export type LocalTaskRecommendationTransition =
  | { ok: true; row: LocalTaskRecommendationRow }
  /** Not in `from`, closed, gone, or another revision: the row as it is now, for a `stale` reply. */
  | { ok: false; row: LocalTaskRecommendationRow | null }

/** The only way a row changes state; every change bumps its revision. */
export function transitionLocalTaskRecommendation(
  db: LocalTasksDatabase,
  id: string,
  from: readonly LocalTaskRecommendationState[],
  to: LocalTaskRecommendationState,
  patch: LocalTaskRecommendationPatch,
  now: number,
  expectedRevision?: number,
  /** Confirming or declining the draft of an ended session. */
  closedToo = false
): LocalTaskRecommendationTransition {
  const current = readLocalTaskRecommendation(db, id)
  if (
    !current ||
    (current.closedAt !== null && !closedToo) ||
    !from.includes(current.state) ||
    (expectedRevision !== undefined && expectedRevision !== current.revision)
  ) {
    return { ok: false, row: current }
  }
  db.prepare(
    `UPDATE ${TABLE} SET state = ?, updated_at = ?, revision = revision + 1 WHERE id = ?`
  ).run(to, now, id)
  writePatch(db, id, patch)
  touchIfShown(db, current.state, to)
  if (current.state !== to) {
    const failure = patch.failure?.code ?? ''
    const took = typeof patch.meta?.durationMs === 'number' ? `${patch.meta.durationMs}ms` : ''
    console.info(
      LOG,
      id,
      current.paneKey ?? current.sessionId,
      `${current.state} → ${to}`,
      failure,
      took
    )
  }
  const row = readLocalTaskRecommendation(db, id)
  return row ? { ok: true, row } : { ok: false, row: null }
}

/**
 * Startup housekeeping: drops settled rows untouched for 90 days, and ends analyses the previous
 * run never finished, since only a live process can finish them.
 */
export function tidyLocalTaskRecommendations(db: LocalTasksDatabase, now: number): void {
  if (db.readOnly) {
    return
  }
  db.transaction(() => {
    const purged = db
      .prepare(
        `DELETE FROM ${TABLE} WHERE (updated_at < ? AND state NOT IN ('pending', 'linked'))
           OR (closed_at < ? AND state = 'pending')`
      )
      .run(now - RETENTION_MS, now - RETENTION_MS)
    if (purged.changes > 0) {
      db.touch('recommendations')
    }
    for (const row of readLocalTaskRecommendationRows(
      db,
      "state = 'analyzing' AND closed_at IS NULL"
    )) {
      const to = row.draft ? 'pending' : 'entry'
      transitionLocalTaskRecommendation(db, row.id, ['analyzing'], to, {}, now)
    }
  })
}

/** A session just linked by any path: its open row becomes `linked` in the same write. */
export function noteLocalTaskSessionLinked(
  db: LocalTasksDatabase,
  link: LocalTaskSessionLink,
  now: number,
  selfInstallationId?: string | null
): void {
  if (!link.paneKey && !link.sessionId) {
    return
  }
  for (const hostId of localTaskSessionHostAliases(link.hostId, selfInstallationId)) {
    if (toLocalTaskOwnedHostId(hostId) !== hostId) {
      continue
    }
    const row = findOpenLocalTaskRecommendation(db, { ...link, hostId })
    if (!row || (row.state === 'linked' && row.linkId === link.id)) {
      continue
    }
    transitionLocalTaskRecommendation(
      db,
      row.id,
      LOCAL_TASK_RECOMMENDATION_STATES,
      'linked',
      {
        taskId: link.taskId,
        linkId: link.id,
        suggestion: null,
        failure: null,
        // Why: an analysis still running for this row must not land on a linked session.
        generation: row.state === 'analyzing' ? row.generation + 1 : row.generation
      },
      now
    )
  }
}

/** Rows whose link is gone (unlinked, its workspace unlinked, its task deleted) go back to entry. */
export function releaseUnlinkedLocalTaskRecommendations(db: LocalTasksDatabase, now: number): void {
  const orphans = readLocalTaskRecommendationRows(
    db,
    `state = 'linked' AND closed_at IS NULL
       AND (link_id IS NULL OR link_id NOT IN (SELECT id FROM local_task_sessions))`
  )
  for (const row of orphans) {
    transitionLocalTaskRecommendation(
      db,
      row.id,
      ['linked'],
      'entry',
      { taskId: null, linkId: null, suggestion: null },
      now
    )
  }
}

/** Saves a pending card's draft as the person left it. */
export function editLocalTaskRecommendation(
  db: LocalTasksDatabase,
  input: LocalTaskRecommendationEdit,
  now: number
): LocalTaskResult<{ recommendation: LocalTaskRecommendation }> {
  const moved = transitionLocalTaskRecommendation(
    db,
    input.id,
    ['pending'],
    'pending',
    { draft: input.draft, editedFields: input.editedFields },
    now,
    input.expectedRevision,
    true
  )
  return moved.ok
    ? { ok: true, recommendation: toLocalTaskRecommendation(moved.row) }
    : { ok: false, code: 'stale' }
}

/** "Not this": the session goes back to the plain entry; the draft stays for a later look. */
export function dismissLocalTaskRecommendation(
  db: LocalTasksDatabase,
  input: LocalTaskRecommendationDismiss,
  now: number
): LocalTaskResult<{ recommendation: LocalTaskRecommendation }> {
  const meta = readLocalTaskRecommendation(db, input.id)?.meta
  // Why marked: only 不要 is a refusal; unlinking or stopping leaves a draft nobody turned down.
  const moved = transitionLocalTaskRecommendation(
    db,
    input.id,
    ['pending'],
    'entry',
    { failure: null, meta: { ...meta, declined: true } },
    now,
    input.expectedRevision,
    true
  )
  return moved.ok
    ? { ok: true, recommendation: toLocalTaskRecommendation(moved.row) }
    : { ok: false, code: 'stale' }
}
