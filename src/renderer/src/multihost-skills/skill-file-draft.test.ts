import { expect, it } from 'vitest'
import type { WorkbenchFile } from '../../../shared/multihost-skills/workbench-contract'
import { changeDraftFile, filesWithDraft, rebaseReviewedFiles } from './skill-file-draft'

function file(path: string, content: string): WorkbenchFile {
  return { path, content, executable: false, encoding: 'utf8' }
}
it('persists only changed files, restores deletions and preserves untouched newer host files', () => {
  const large = file('asset', 'a'.repeat(3_000_000))
  const original = file('SKILL.md', 'title')
  const base = { name: 'demo', version: 'base', files: [original, large, file('remove', '')] }
  const edited = file('SKILL.md', 'revised')
  const draft = changeDraftFile(base, changeDraftFile(base, null, 'SKILL.md', edited), 'remove')
  expect(draft).toEqual({ expectedVersion: 'base', edits: [edited], deleted: ['remove'] })
  const fresh = file('asset', 'newer on host')
  expect(filesWithDraft([original, fresh, file('remove', '')], draft)).toEqual(
    expect.arrayContaining([edited, fresh])
  )
  expect(filesWithDraft(base.files, draft)).toHaveLength(2)
  const legacy = { expectedVersion: 'older', files: [edited, large] }
  expect(changeDraftFile(base, legacy, 'SKILL.md', original)).toEqual({
    expectedVersion: 'older',
    edits: [],
    deleted: ['remove']
  })
  const add = file('new', 'new')
  expect(changeDraftFile(base, changeDraftFile(base, null, 'new', add), 'new')).toBeNull()
})

it('rebases a legacy snapshot using only the reviewed paths and keeps current host additions', () => {
  const prior = [file('SKILL.md', 'mine'), file('large', 'x'.repeat(3_000_000))]
  const current = {
    name: 'demo',
    version: 'fresh',
    files: [
      file('SKILL.md', 'theirs'),
      prior[1],
      file('new', 'host-only'),
      file('gone', 'removed in draft')
    ]
  }
  const draft = rebaseReviewedFiles(current, prior, ['SKILL.md', 'gone'])
  expect(draft).toEqual({ expectedVersion: 'fresh', edits: [prior[0]], deleted: ['gone'] })
  expect(filesWithDraft(current.files, draft)).toContainEqual(file('new', 'host-only'))
})
