import { describe, expect, it } from 'vitest'
import { parseTypedPath } from './typed-path-lookup'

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
