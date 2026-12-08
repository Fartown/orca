import { describe, expect, it } from 'vitest'
// Why a value import: the Bun runner only moves SQLite tests to Node when they import this directly.
import { LocalTasksDatabase } from '../local-tasks-database'
import { countLocalTaskRecommendationTurn } from './local-task-recommendation-counting'
import { LocalTaskRecommendationSessionEnds } from './local-task-recommendation-session-ends'
import { readLocalTaskRecommendationRows } from './local-task-recommendation-store'

type Seen = 'live' | 'exited' | 'unknown'

function draft(db: LocalTasksDatabase, paneKey: string): void {
  countLocalTaskRecommendationTurn(
    db,
    {
      worktreeId: 'repo::/work/shop',
      surface: 'terminal',
      paneKey,
      providerSessionId: `provider-${paneKey}`,
      agent: 'claude'
    },
    {
      preexisting: false,
      title: paneKey,
      rule: {
        kind: 'new',
        task: { title: paneKey, description: '' },
        projectId: null,
        newProject: { name: 'shop', prefix: 'SHOP', repoId: 'orca-project-1' },
        parentId: null,
        reason: ''
      },
      prompt: 'add export',
      reply: 'done'
    },
    1_000
  )
}

function ended(db: LocalTasksDatabase): Record<string, string | null> {
  return Object.fromEntries(
    readLocalTaskRecommendationRows(db, '1 = 1').map((row) => [
      row.title,
      row.closedAt === null ? null : row.endedReason
    ])
  )
}

describe('reconciling sessions after a restart', () => {
  it('closes only on evidence, and a pane nothing is known of only once terminals are back', async () => {
    const db = LocalTasksDatabase.openTransient()
    const panes: Record<string, Seen> = { 'a:1': 'live', 'b:1': 'exited', 'c:1': 'unknown' }
    Object.keys(panes).forEach((paneKey) => draft(db, paneKey))
    let restored: () => void = () => {}
    const jobs: (() => void)[] = []
    const ends = new LocalTaskRecommendationSessionEnds({
      db,
      now: () => 2_000,
      watching: () => true,
      queue: (work) => jobs.push(work),
      sessionEnded: () => {},
      ports: {
        paneSession: (paneKey) => panes[paneKey] ?? 'unknown',
        chatEnded: () => null,
        isOrchestrationWorker: () => false,
        sessionsRestored: new Promise<void>((resolve) => {
          restored = resolve
        })
      }
    })
    const drain = (): void => jobs.splice(0).forEach((work) => work())

    ends.reconcile()
    drain()
    expect(ended(db)).toEqual({ 'a:1': null, 'b:1': 'reconciled', 'c:1': null })

    restored()
    await Promise.resolve()
    await Promise.resolve()
    drain()
    expect(ended(db)).toEqual({ 'a:1': null, 'b:1': 'reconciled', 'c:1': 'reconciled' })
    db.close()
  })
})
