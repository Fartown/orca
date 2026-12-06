import { toLocalTaskOwnedHostId } from '../../../shared/local-tasks/local-task-endpoint-ids'
import { LOCAL_TASK_RECOMMEND_MAX_DEPTH } from '../../../shared/local-tasks/local-task-hierarchy'
import type { LocalTaskResult } from '../../../shared/local-tasks/local-task-types'
import type {
  LocalTaskRecommendation,
  LocalTaskSessionRef
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { findSessionConflict } from '../local-task-link-rows'
import { readLocalTask, readLocalTaskLineageIds } from '../local-task-store'
import {
  toLocalTaskRecommendation,
  type LocalTaskRecommendationSource
} from './local-task-recommendation-rows'
import {
  findOpenLocalTaskRecommendation,
  insertLocalTaskRecommendation
} from './local-task-recommendation-store'

type SeedResult = LocalTaskResult<{ recommendation: LocalTaskRecommendation | null }>

/**
 * A forked or handed-off session continues its source session's task: it starts as a pending
 * recommendation of that task, with no model run. A session that already has an open row keeps it;
 * a linked one gets none. Called once the host has matched the new session to its source.
 */
export function seedLocalTaskRecommendation(
  db: LocalTasksDatabase,
  input: {
    session: LocalTaskSessionRef
    sourceTaskId: string
    origin: LocalTaskRecommendationSource['origin']
  },
  now: number,
  selfInstallationId?: string | null
): SeedResult {
  if (db.readOnly) {
    return { ok: false, code: 'read_only' }
  }
  const hostId = toLocalTaskOwnedHostId(input.session.hostId)
  if (!hostId) {
    return { ok: false, code: 'host_not_owned' }
  }
  const session = { ...input.session, hostId }
  return db.transaction((): SeedResult => {
    const open = findOpenLocalTaskRecommendation(db, session)
    if (open) {
      return { ok: true, recommendation: toLocalTaskRecommendation(open) }
    }
    const claim = {
      hostId,
      paneKey: session.paneKey ?? null,
      sessionId: session.sessionId ?? null
    }
    if (findSessionConflict(db, claim, null, selfInstallationId)) {
      return { ok: true, recommendation: null }
    }
    const task = readLocalTask(db, input.sourceTaskId)
    if (!task) {
      return { ok: false, code: 'not_found' }
    }
    // Why: a new task beside a third-level source would sit at the fourth level.
    const deep = readLocalTaskLineageIds(db, task.id).length >= LOCAL_TASK_RECOMMEND_MAX_DEPTH
    const row = insertLocalTaskRecommendation(
      db,
      {
        session,
        state: 'pending',
        origin: 'source',
        // Why: a session that starts with its task named never needs the automatic analysis.
        autoUsed: true,
        source: { origin: input.origin, taskId: task.id },
        draft: {
          kind: 'existing',
          taskId: task.id,
          reason: '',
          fallback: {
            kind: 'new',
            task: { title: task.title.slice(0, 200), description: '' },
            projectId: task.projectId,
            parentId: deep ? task.parentId : task.id,
            reason: ''
          }
        }
      },
      now
    )
    return { ok: true, recommendation: toLocalTaskRecommendation(row) }
  })
}
