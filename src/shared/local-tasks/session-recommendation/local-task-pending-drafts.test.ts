import { describe, expect, it } from 'vitest'
import { codexHomeOf, groupLocalTaskPendingDrafts } from './local-task-pending-drafts'
import type { LocalTaskRecommendation } from './local-task-recommendation-schemas'

const DAY = 24 * 60 * 60 * 1000
const NOW = 100 * DAY

function entry(id: string, patch: Partial<LocalTaskRecommendation>) {
  const row: LocalTaskRecommendation = {
    id,
    session: { hostId: 'local', worktreeId: 'w1', surface: 'terminal', paneKey: 'tab:leaf' },
    state: 'pending',
    origin: 'auto',
    draft: {
      kind: 'new',
      task: { title: id, description: '' },
      projectId: 'p1',
      parentId: null,
      reason: ''
    },
    editedFields: [],
    failure: null,
    taskId: null,
    suggestion: null,
    revision: 1,
    updatedAt: 0,
    ...patch
  }
  return { row }
}

describe('drafts still to confirm', () => {
  it('lists running sessions by update and ended ones by end, archiving at two weeks', () => {
    const groups = groupLocalTaskPendingDrafts(
      [
        entry('older', { updatedAt: 1 }),
        entry('newer', { updatedAt: 2 }),
        entry('analyzing', { state: 'analyzing' }),
        entry('no-draft', { draft: null })
      ],
      [
        entry('week', { closedAt: NOW - 7 * DAY }),
        entry('today', { closedAt: NOW - 1 }),
        entry('almost', { closedAt: NOW - 14 * DAY + 1 }),
        entry('fortnight', { closedAt: NOW - 14 * DAY }),
        entry('ancient', { closedAt: NOW - 90 * DAY })
      ],
      NOW
    )
    const ids = (list: { row: LocalTaskRecommendation }[]) => list.map((item) => item.row.id)
    expect(ids(groups.open)).toEqual(['newer', 'older'])
    expect(ids(groups.closed)).toEqual(['today', 'week', 'almost'])
    expect(ids(groups.archived)).toEqual(['fortnight', 'ancient'])
  })

  it('finds the Codex home above a session file on either path style', () => {
    expect(codexHomeOf('/home/u/.codex/sessions/2026/01/02/rollout.jsonl')).toBe('/home/u/.codex')
    expect(codexHomeOf('C:\\Users\\u\\.codex\\archived_sessions\\r.jsonl')).toBe(
      'C:\\Users\\u\\.codex'
    )
    expect(codexHomeOf('/tmp/transcript.jsonl')).toBeNull()
    expect(codexHomeOf(null)).toBeNull()
  })
})
