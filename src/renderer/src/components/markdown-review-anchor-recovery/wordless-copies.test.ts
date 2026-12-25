import { describe, expect, it } from 'vitest'
import { buildMarkdownAnchorDocumentIndex } from './markdown-review-anchor-document'
import { pickCopy, wordsAround } from './wordless-copies'

/** Lines of a document: words, or `#` and a letter for each time the same drawing is in it. */
type Lines = readonly string[]

const isDrawing = (line: string): boolean => line.startsWith('#')

function open(lines: Lines) {
  const doc = buildMarkdownAnchorDocumentIndex(
    lines.map((line, at) => ({
      startLine: at + 1,
      endLine: at + 1,
      text: isDrawing(line) ? '' : line,
      hasContent: true
    }))
  )
  const drawings = lines.flatMap((line, at) => (isDrawing(line) ? [at] : []))
  return { drawings, around: (at: number) => wordsAround(doc, at) }
}

/** Which drawing a note put on `name` in `before` is on once the document is `after`. */
function noteOn(name: string, before: Lines, after: Lines): string | undefined {
  const at = before.indexOf(name)
  const { drawings, around } = open(before)
  const copies = { nth: drawings.indexOf(at), of: drawings.length }
  const now = open(after)
  const picked = pickCopy(
    now.drawings,
    { copies, ...around(at) },
    (place) => place === at,
    now.around
  )
  return picked === undefined ? undefined : after[picked]
}

const DOC = ['开头', '#a', '中间', '#b', '结尾']

describe('a note on a drawing that is in the document more than once', () => {
  it.each<[string, Lines]>([
    ['words above it', ['新的', '又一段', ...DOC]],
    ['words on one side of it', ['开头', '#a', '中间', '新的', '#b', '结尾']],
    ['both parts in the other order', ['中间', '#b', '结尾', '开头', '#a', '中间']],
    ['one more of it before them', ['新的', '#c', '再来', ...DOC]],
    ['no other one', ['中间', '#b', '结尾']]
  ])('is still on the same one after %s', (_change, after) => {
    expect(noteOn('#b', DOC, after)).toBe('#b')
  })

  it('goes by the order where the words around them are the same', () => {
    const row = ['标题', '#a', '#b', '结尾']
    expect(noteOn('#b', row, ['新的', ...row])).toBe('#b')
    expect(noteOn('#a', row, ['新的', ...row])).toBe('#a')
  })

  it('is on none once its own is gone', () => {
    expect(noteOn('#a', DOC, ['换过的开头', '换过的中间', '#b', '结尾'])).toBeUndefined()
  })
})
