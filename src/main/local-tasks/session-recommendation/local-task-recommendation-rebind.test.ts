import { describe, expect, it } from 'vitest'
// Why a value import: the Bun runner only moves SQLite tests to Node when they import this directly.
import { LocalTasksDatabase } from '../local-tasks-database'
import {
  countLocalTaskRecommendationTurn,
  type LocalTaskRecommendationCountedSession
} from './local-task-recommendation-counting'
import { rebindLocalTaskRecommendation } from './local-task-recommendation-rebind'
import { closeLocalTaskRecommendationSession } from './local-task-recommendation-session-end'
import { readLocalTaskRecommendationRows } from './local-task-recommendation-store'

function turn(
  db: LocalTasksDatabase,
  session: LocalTaskRecommendationCountedSession,
  now: number,
  title = 'Export orders'
) {
  countLocalTaskRecommendationTurn(
    db,
    session,
    {
      preexisting: true,
      title,
      rule: {
        kind: 'new',
        task: { title: 'Export orders', description: '' },
        projectId: null,
        newProject: { name: 'shop', prefix: 'SHOP', repoId: 'orca-project-1' },
        parentId: null,
        reason: ''
      },
      prompt: 'go on',
      reply: 'done'
    },
    now
  )
}

describe('a draft moved to a new session', () => {
  it('counts the new session on the same draft, and leaves a session that has its own alone', () => {
    const db = LocalTasksDatabase.openTransient()
    const old: LocalTaskRecommendationCountedSession = {
      worktreeId: 'repo::/work/shop',
      surface: 'chat',
      sessionId: 'chat-1',
      providerSessionId: null,
      agent: 'claude'
    }
    turn(db, old, 1_000)
    closeLocalTaskRecommendationSession(db, { sessionId: 'chat-1' }, 'exited', 2_000)
    const [draft] = readLocalTaskRecommendationRows(db, '1 = 1')
    const next: LocalTaskRecommendationCountedSession = {
      worktreeId: 'repo::/work/shop',
      surface: 'terminal',
      paneKey: 'tab:leaf',
      providerSessionId: 'provider-2',
      agent: 'codex'
    }

    expect(rebindLocalTaskRecommendation(db, draft!.id, next, 3_000)).toBe(true)
    turn(db, next, 4_000, 'Carry on the work of an earlier session')

    const rows = readLocalTaskRecommendationRows(db, '1 = 1')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: draft!.id,
      surface: 'terminal',
      paneKey: 'tab:leaf',
      sessionId: null,
      providerSessionId: 'provider-2',
      agent: 'codex',
      closedAt: null,
      turns: 2,
      // The new session is named after its opening words; the draft keeps naming the work.
      draft: { task: { title: 'Export orders' } }
    })
    // An open draft is not an ended session's: nothing moves it.
    expect(
      rebindLocalTaskRecommendation(db, draft!.id, { ...next, paneKey: 'other:leaf' }, 5_000)
    ).toBe(false)
    db.close()
  })
})
