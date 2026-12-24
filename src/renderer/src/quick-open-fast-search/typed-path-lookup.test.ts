import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DirEntry } from '../../../shared/file-listing/directory-entry'
import { lookupTypedPath, narrowTypedPathMatch, parseTypedPath } from './typed-path-lookup'

const host = vi.hoisted(() => {
  const directories: Record<string, DirEntry[]> = {}
  const gitIgnored: string[] = []
  return { directories, gitIgnored }
})

vi.mock('@/runtime/files/reads/runtime-directory-read', () => ({
  // Case-insensitive, like macOS and Windows disks.
  readRuntimeDirectory: async (_context: unknown, path: string) => {
    const found = Object.keys(host.directories).find(
      (directory) => directory.toLowerCase() === path.toLowerCase()
    )
    if (found === undefined) {
      throw new Error('ENOENT')
    }
    return host.directories[found]
  }
}))
vi.mock('@/runtime/source-control/git/runtime-git-status-client', () => ({
  getRuntimeGitIgnoredPaths: async (_context: unknown, paths: string[]) =>
    paths.filter((path) => host.gitIgnored.includes(path))
}))

const file = (name: string): DirEntry => ({ name, isDirectory: false, isSymlink: false })
const folder = (name: string): DirEntry => ({ name, isDirectory: true, isSymlink: false })
// How hosts report a linked folder unless they were asked to follow it.
const link = (name: string): DirEntry => ({ name, isDirectory: false, isSymlink: true })

const context = { target: { kind: 'local' as const }, worktreeId: 'w', worktreePath: '/repo' }
const lookup = (query: string, options: Partial<Parameters<typeof lookupTypedPath>[2]> = {}) => {
  const typed = parseTypedPath(query)
  return (
    typed &&
    lookupTypedPath(context, typed, { hideGitIgnored: false, followSymlinks: false, ...options })
  )
}

beforeEach(() => {
  host.gitIgnored.length = 0
  host.directories = {
    '/repo': [folder('Sources'), folder('tmp'), folder('.git'), link('out')],
    '/repo/Sources': [file('Main.swift'), file('Other.swift')],
    '/repo/.git': [file('config')],
    '/repo/out': [file('secret.md')],
    '/repo/tmp': [folder('2026-12-18-review'), folder('nested-wt'), file('note.md')],
    '/repo/tmp/2026-12-18-review': [file('report.md'), folder('raw')],
    '/repo/tmp/nested-wt': [file('note.md')]
  }
})

describe('parseTypedPath', () => {
  it.each([
    ['tmp/a/report.md', { directory: 'tmp/a', name: 'report.md' }],
    ['./tmp/a/rep', { directory: 'tmp/a', name: 'rep' }],
    ['tmp\\a\\report.md', { directory: 'tmp/a', name: 'report.md' }],
    ['tmp/a/', { directory: 'tmp/a', name: '' }],
    ['..name/file.md', { directory: '..name', name: 'file.md' }]
  ])('reads %s inside the workspace', (query, expected) => {
    expect(parseTypedPath(query)).toEqual(expected)
  })

  it.each([
    'report.md',
    '../secrets/key',
    'tmp/../../secrets/key',
    'tmp\\..\\..\\secrets\\key',
    './../secrets/key',
    'tmp/..',
    'tmp//report.md',
    '/etc/passwd',
    'C:\\Users\\me\\key',
    '\\\\server\\share\\key',
    'tmp/a\0/key',
    '.git/config',
    'web/node_modules/pkg/index.js'
  ])('never reads a directory for %s', (query) => {
    expect(parseTypedPath(query)).toBeNull()
  })
})

describe('lookupTypedPath', () => {
  it('lists the files of a folder named in part', async () => {
    expect(await lookup('tmp/2026-12-18')).toEqual({
      files: ['tmp/2026-12-18-review/report.md'],
      exactPath: null,
      truncated: false
    })
  })

  it('answers with the spelling on disk, so a miscased path is not listed twice', async () => {
    expect(await lookup('sources/main.swift')).toEqual({
      files: ['Sources/Main.swift'],
      exactPath: 'Sources/Main.swift',
      truncated: false
    })
  })

  it.each(['.GIT/config', 'out/secret.md'])('finds nothing through %s', async (query) => {
    expect((await lookup(query))?.files).toEqual([])
  })

  it('does not open a link under the name of a real folder that differs only in case', async () => {
    host.directories['/repo'].unshift(folder('Out'))
    expect((await lookup('out/secret.md'))?.files).toEqual([])
  })

  it('leaves out nested worktrees and, when they are hidden, Git-ignored files', async () => {
    host.gitIgnored.push('tmp/note.md')
    expect((await lookup('tmp/n', { excludePaths: ['/repo/tmp/nested-wt'] }))?.files).toEqual([
      'tmp/note.md'
    ])
    expect(
      await lookup('tmp/note.md', {
        excludePaths: ['/repo/tmp/nested-wt'],
        hideGitIgnored: true
      })
    ).toEqual({ files: [], exactPath: null, truncated: false })
  })

  it('says so when a folder holds more than it shows', async () => {
    host.directories['/repo/tmp'] = Array.from({ length: 51 }, (_, index) => file(`${index}.md`))
    const match = await lookup('tmp/')
    expect([match?.files.length, match?.truncated]).toEqual([50, true])
  })
})

describe('narrowTypedPathMatch', () => {
  const match = { files: ['tmp/a.md', 'tmp/build/x.md'], exactPath: null, truncated: false }
  const typed = { directory: 'tmp', name: '' }

  it('keeps only what the longer name still matches, and nothing from another folder', () => {
    expect(narrowTypedPathMatch({ typed, match }, { directory: 'tmp', name: 'BU' }).files).toEqual([
      'tmp/build/x.md'
    ])
    expect(narrowTypedPathMatch({ typed, match }, { directory: 'src', name: '' }).files).toEqual([])
  })
})
