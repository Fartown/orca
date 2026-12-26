import { describe, expect, it } from 'vitest'
import { documentGroup, documentsInOrder, documentTree } from './document-group'

const documentAt = (relativePath: string) => {
  const basename = relativePath.slice(relativePath.lastIndexOf('/') + 1)
  return { filePath: `/w/${relativePath}`, relativePath, basename, name: basename.slice(0, -3) }
}
const MANY = Array.from({ length: 31 }, (_, index) => `docs/issue/other-${index}/journal.md`)
const LETTER = [
  'docs/issue/letters/journal.md',
  'docs/issue/letters/requirements/letters.md',
  'docs/issue/letters/tests/cases/reading.md'
]
const PATHS = ['README.md', 'docs/issue/README.md', ...MANY, ...LETTER]

describe('documentGroup', () => {
  it('has the documents of one requirement together, from any of them', () => {
    for (const path of LETTER) {
      expect(documentGroup(PATHS, path)).toBe('docs/issue/letters')
    }
  })

  it('stops below a folder with more than thirty', () => {
    expect(documentGroup(PATHS, 'docs/issue/README.md')).toBe('docs/issue')
    expect(documentGroup(PATHS.slice(0, 6), 'docs/issue/other-1/journal.md')).toBe('')
  })

  it('goes past a folder that only holds folders, without stopping there', () => {
    const paths = ['a/b/c/one.md', 'a/b/c/two.md']
    expect(documentGroup(paths, 'a/b/c/one.md')).toBe('a/b/c')
    expect(documentGroup([...paths, 'top.md'], 'a/b/c/one.md')).toBe('')
  })
})

describe('documentTree', () => {
  const tree = documentTree(PATHS.map(documentAt), 'docs/issue/letters')

  it('makes one row of folders with nothing else in them', () => {
    expect(tree.folders.map(({ name, total }) => [name, total])).toEqual([
      ['requirements', 1],
      ['tests / cases', 1]
    ])
  })

  it('goes through folders first, then documents, as they are listed', () => {
    expect(documentsInOrder(tree).map(({ relativePath }) => relativePath)).toEqual([
      'docs/issue/letters/requirements/letters.md',
      'docs/issue/letters/tests/cases/reading.md',
      'docs/issue/letters/journal.md'
    ])
  })
})
