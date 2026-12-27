import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GoalEditorDraftContent } from '../../shared/goals/goal-editor-draft-contract'
import type { GoalAcceptanceDrafts } from './goal-acceptance-drafts'
import { GoalEditorDraftStore } from './goal-editor-draft-store'

let home: string
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'goal-draft-list-'))
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

function content(objective: string): GoalEditorDraftContent {
  return {
    fields: {
      objective,
      criteria: [],
      acceptanceDocument: '',
      acceptanceText: '',
      extraChecks: '',
      checkAll: false,
      onBlocked: 'ask',
      judge: 'codex',
      maxTurns: '',
      maxMinutes: '',
      checkTimeoutSeconds: '900'
    },
    target: { worktreeId: 'folder:test', paneKey: null },
    goalId: null,
    documentContext: null,
    generation: null,
    operationId: randomUUID(),
    archived: false
  }
}

it('lists the readable drafts when another draft names a guard this build does not know', async () => {
  const store = new GoalEditorDraftStore(home, {
    cancel: vi.fn<GoalAcceptanceDrafts['cancel']>().mockResolvedValue(null),
    get: vi.fn<GoalAcceptanceDrafts['get']>().mockResolvedValue(null)
  })
  const readable = randomUUID()
  const unknown = randomUUID()
  await store.save({ editorDraftId: readable, expectedRevision: 0, content: content('keep') })
  await store.save({ editorDraftId: unknown, expectedRevision: 0, content: content('newer') })
  const path = join(home, 'v2', 'editor-drafts', `${unknown}.json`)
  const record = JSON.parse(await readFile(path, 'utf8'))
  await writeFile(path, JSON.stringify({ ...record, fields: { ...record.fields, judge: 'next' } }))

  const { items } = await store.list()

  expect(items.map((item) => item.editorDraftId)).toEqual([readable])
  await expect(store.get(unknown)).rejects.toThrow()
  expect(JSON.parse(await readFile(path, 'utf8')).fields.judge).toBe('next')
})
