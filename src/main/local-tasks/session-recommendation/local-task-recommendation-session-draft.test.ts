import { describe, expect, it } from 'vitest'
// Why a value import: the Bun runner only moves SQLite tests to Node when they import this directly.
import { LocalTasksDatabase } from '../local-tasks-database'
import type { NewTaskDraft } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import {
  countLocalTaskRecommendationTurn,
  type LocalTaskRecommendationCountedSession
} from './local-task-recommendation-counting'
import { listClosedLocalTaskRecommendationDrafts } from './local-task-recommendation-closed-rows'
import { closeLocalTaskRecommendationSession } from './local-task-recommendation-session-end'
import { settleLocalTaskRecommendation } from './local-task-recommendation-settle'
import {
  editLocalTaskRecommendation,
  findOpenLocalTaskRecommendation
} from './local-task-recommendation-store'

const session: LocalTaskRecommendationCountedSession = {
  worktreeId: 'repo::/work/shop',
  surface: 'terminal',
  paneKey: 'tab:leaf',
  providerSessionId: 'provider-1',
  agent: 'claude'
}

function ruleDraft(title: string): NewTaskDraft {
  return {
    kind: 'new',
    task: { title, description: '' },
    projectId: null,
    newProject: { name: 'shop', prefix: 'SHOP', repoId: 'orca-project-1' },
    parentId: null,
    reason: ''
  }
}

function turn(db: LocalTasksDatabase, now: number, title = 'Export orders') {
  return countLocalTaskRecommendationTurn(
    db,
    session,
    { preexisting: false, title, rule: ruleDraft(title), prompt: 'add export', reply: 'done' },
    now
  )
}

function open(db: LocalTasksDatabase) {
  const row = findOpenLocalTaskRecommendation(db, { hostId: 'local', paneKey: 'tab:leaf' })
  if (!row) {
    throw new Error('no open row')
  }
  return row
}

describe('a session draft', () => {
  it('is there to confirm from the first turn, before any analysis', () => {
    const db = LocalTasksDatabase.openTransient()
    expect(turn(db, 1_000)).toBeNull()
    expect(open(db)).toMatchObject({
      state: 'pending',
      draftSource: 'rule',
      turns: 1,
      autoUsed: false,
      draft: { kind: 'new', task: { title: 'Export orders' } },
      turnNotes: ['add export → done']
    })
    db.close()
  })

  it('stays as it was when the automatic analysis fails or finds nothing to track', () => {
    const db = LocalTasksDatabase.openTransient()
    turn(db, 1_000)
    const request = turn(db, 2_000)
    expect(request).not.toBeNull()
    expect(open(db)).toMatchObject({ state: 'pending', autoUsed: true })
    if (!request) {
      throw new Error('no analysis asked')
    }

    settleLocalTaskRecommendation(
      db,
      request,
      { kind: 'outcome', outcome: { kind: 'none', reason: 'only a question' } },
      {},
      3_000,
      null
    )

    expect(open(db)).toMatchObject({
      state: 'pending',
      draftSource: 'rule',
      failure: null,
      draft: { kind: 'new', task: { title: 'Export orders' } }
    })
    // The one automatic analysis is spent; later turns ask for no other.
    expect(turn(db, 4_000)).toBeNull()
    db.close()
  })

  it('takes the analysis but keeps the fields the person changed', () => {
    const db = LocalTasksDatabase.openTransient()
    turn(db, 1_000)
    const before = open(db)
    const edited = db.transaction(() =>
      editLocalTaskRecommendation(
        db,
        {
          clientOperationId: 'op-edit',
          id: before.id,
          expectedRevision: before.revision,
          draft: ruleDraft('Order export for finance'),
          editedFields: ['title']
        },
        1_500
      )
    )
    expect(edited.ok).toBe(true)
    const request = turn(db, 2_000, 'a renamed session')
    if (!request) {
      throw new Error('no analysis asked')
    }

    settleLocalTaskRecommendation(
      db,
      request,
      {
        kind: 'outcome',
        outcome: {
          kind: 'draft',
          draft: {
            ...ruleDraft('CSV export of orders'),
            task: { title: 'CSV export of orders', description: 'Streamed CSV download.' }
          }
        }
      },
      {},
      3_000,
      null
    )

    expect(open(db)).toMatchObject({
      state: 'pending',
      draftSource: 'model',
      draft: {
        kind: 'new',
        task: { title: 'Order export for finance', description: 'Streamed CSV download.' }
      }
    })
    db.close()
  })
})

describe('a session that ended', () => {
  it('keeps its draft to answer, and takes it up again when the same agent session returns', () => {
    const db = LocalTasksDatabase.openTransient()
    turn(db, 1_000)
    const id = open(db).id

    expect(closeLocalTaskRecommendationSession(db, { paneKey: 'tab:leaf' }, 'exited', 2_000)).toBe(
      true
    )
    expect(findOpenLocalTaskRecommendation(db, { hostId: 'local', paneKey: 'tab:leaf' })).toBeNull()
    expect(listClosedLocalTaskRecommendationDrafts(db)).toMatchObject([
      { id, state: 'pending', closedAt: 2_000, endedReason: 'exited', progressText: 'done' }
    ])

    // Resumed in another pane: the same row, not a second draft.
    const resumed = { ...session, paneKey: 'tab-2:leaf' }
    db.transaction(() =>
      countLocalTaskRecommendationTurn(
        db,
        resumed,
        { preexisting: true, title: null, rule: ruleDraft('Export orders'), reply: 'more' },
        3_000
      )
    )
    expect(listClosedLocalTaskRecommendationDrafts(db)).toEqual([])
    expect(
      findOpenLocalTaskRecommendation(db, { hostId: 'local', paneKey: 'tab-2:leaf' })
    ).toMatchObject({ id, closedAt: null, endedReason: null, turns: 2, progressText: 'more' })
    db.close()
  })

  it('leaves its draft when a new agent session takes the pane', () => {
    const db = LocalTasksDatabase.openTransient()
    turn(db, 1_000)
    const first = open(db).id

    countLocalTaskRecommendationTurn(
      db,
      { ...session, providerSessionId: 'provider-2' },
      { preexisting: false, title: 'Refunds', rule: ruleDraft('Refunds') },
      2_000
    )

    expect(open(db)).toMatchObject({ providerSessionId: 'provider-2', turns: 1 })
    expect(listClosedLocalTaskRecommendationDrafts(db)).toMatchObject([{ id: first }])
    db.close()
  })
})
