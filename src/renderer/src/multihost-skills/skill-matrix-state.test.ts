import { expect, it } from 'vitest'
import type { WorkbenchSkill } from '../../../shared/multihost-skills/workbench-contract'
import { matrixCell } from './skill-matrix-state'

const baseline: WorkbenchSkill = {
  name: 'reader',
  description: null,
  canonical: true,
  placements: [],
  version: '1'.repeat(64),
  updatedAt: null,
  fileCount: 1,
  gitStatus: null,
  dirtyWorktree: null
}

it('distinguishes current, changed and absent packages using a completed host inventory', () => {
  expect(matrixCell(true, true, baseline, baseline)).toBe('same')
  expect(matrixCell(true, true, { ...baseline, version: '2'.repeat(64) }, baseline)).toBe('changed')
  expect(matrixCell(true, true, undefined, baseline)).toBe('missing')
})

it.each(['copy', 'disabled-copy'] as const)(
  'preserves the %s classification despite an identical canonical version',
  (state) => {
    const copy = {
      ...baseline,
      placements: [{ agent: 'claude', label: 'Claude', path: '.claude/skills/reader', state }]
    }
    expect(matrixCell(true, true, copy, baseline)).toBe('fork')
  }
)

it('keeps unreachable, unobserved and unreadable inventory out of aligned or missing states', () => {
  expect(matrixCell(false, true, baseline, baseline)).toBe('offline')
  expect(matrixCell(true, false, undefined, baseline)).toBe('unknown')
  expect(matrixCell(true, true, { ...baseline, error: 'EACCES' }, baseline)).toBe('unknown')
  expect(matrixCell(true, true, { ...baseline, version: null }, baseline)).toBe('unknown')
  expect(matrixCell(true, true, baseline, undefined)).toBe('unknown')
})
