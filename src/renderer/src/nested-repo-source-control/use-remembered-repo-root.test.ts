import { describe, expect, it } from 'vitest'
import { rememberedRepoRootKey, resolveRememberedRepoRoot } from './use-remembered-repo-root'

describe('remembered repository selection', () => {
  it('keeps one workspace apart from the same worktree id on another host', () => {
    expect(rememberedRepoRootKey(null, 'wt-1')).toBe('local::wt-1')
    expect(rememberedRepoRootKey(undefined, 'wt-1')).toBe('local::wt-1')
    expect(rememberedRepoRootKey('runtime:env-1', 'wt-1')).toBe('runtime:env-1::wt-1')
  })

  it('never shows the selection still held for another workspace', () => {
    const read = (key: string): string | null => (key === 'local::wt-2' ? '/work/b/api' : null)

    expect(
      resolveRememberedRepoRoot(
        { key: 'local::wt-1', root: '/work/a/api' },
        'local::wt-2',
        read,
        'all',
        () => true
      )
    ).toBe('/work/b/api')
    expect(
      resolveRememberedRepoRoot(
        { key: 'local::wt-1', root: '/work/a/api' },
        'local::wt-3',
        read,
        'all',
        () => true
      )
    ).toBe('all')
  })

  it('shows a remembered repository while it is listed and falls back once it is gone', () => {
    const read = (): string | null => null
    const stored = { key: 'local::wt-1', root: '/work/a/api' }

    expect(resolveRememberedRepoRoot(stored, 'local::wt-1', read, 'all', () => true)).toBe(
      '/work/a/api'
    )
    expect(resolveRememberedRepoRoot(stored, 'local::wt-1', read, 'all', () => false)).toBe('all')
    expect(
      resolveRememberedRepoRoot(
        { key: 'local::wt-1', root: 'all' },
        'local::wt-1',
        read,
        'all',
        () => false
      )
    ).toBe('all')
  })
})
