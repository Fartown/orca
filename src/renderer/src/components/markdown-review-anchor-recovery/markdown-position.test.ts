import { expect, it } from 'vitest'
import { buildMarkdownAnchorDocumentIndex } from './markdown-review-anchor-document'
import { captureMarkdownPosition, resolveMarkdownPosition } from './markdown-position'
import {
  DiffCommentDeliverySnapshotSchema,
  DiffCommentSchema
} from '../../../../shared/file-review/diff-comment-schema'
import {
  applyDiffCommentWrite,
  mergeDiffCommentMutation
} from '../../../../shared/file-review/diff-comment-mutation'

function doc(...texts: string[]) {
  return buildMarkdownAnchorDocumentIndex(
    texts.map((text, index) => ({
      text,
      startLine: index * 2 + 1,
      endLine: index * 2 + 1,
      headingText: text.startsWith('#') ? text : undefined
    }))
  )
}
function target(texts: string[], quote: string) {
  const source = doc(...texts)
  const start = source.fullText.lastIndexOf(quote)
  return { quote, anchorContext: captureMarkdownPosition(source, start, start + quote.length) }
}

it('never breaks duplicate ties by saved line or by distance, including a surviving duplicate', () => {
  const old = ['# Pay', 'invoice', 'receipt', 'invoice']
  const note = target(old, 'invoice')
  expect(resolveMarkdownPosition(doc(...old), { quote: 'invoice', endLine: 3 })).toEqual({
    kind: 'ambiguous'
  })
  expect(resolveMarkdownPosition(doc('preface', ...old), note)).toEqual({
    kind: 'exact',
    segments: [{ blockIndex: 4, start: 0, end: 7 }]
  })
  expect(resolveMarkdownPosition(doc('# Pay', 'invoice', 'receipt'), note).kind).not.toBe('exact')
})

it('does not reassign a short value to a different subject or an unrelated section', () => {
  const note = target(['# Q1', 'Income 72%'], '72%')
  expect(resolveMarkdownPosition(doc('# Q1', 'Expense 72%'), note).kind).toBe('missing')
  expect(resolveMarkdownPosition(doc('# Q2', 'Income 72%'), note).kind).toBe('missing')
})

it('requires both sides of a deleted passage and prioritizes a moved intact block', () => {
  const note = target(['Before this', 'Old paragraph', 'After this'], 'Old paragraph')
  expect(resolveMarkdownPosition(doc('Before this', 'After this'), note).kind).toBe('deleted')
  expect(resolveMarkdownPosition(doc('Before this'), note).kind).toBe('missing')
  expect(resolveMarkdownPosition(doc('Before this', 'Rewritten', 'After this'), note)).toEqual({
    kind: 'rewritten',
    segments: [{ blockIndex: 1, start: 0, end: 9 }]
  })
  expect(
    resolveMarkdownPosition(doc('Before this', 'After this', 'Old paragraph'), note).kind
  ).toBe('exact')
})

it('checks the entire long selection, even when only its prefix is available', () => {
  const prefix = 'a'.repeat(2000)
  const note = { ...target([`${prefix}a`, `${prefix}b`], `${prefix}b`), quote: prefix }
  expect(resolveMarkdownPosition(doc(`${prefix}a`, `${prefix}b`), note).kind).toBe('exact')
  expect(resolveMarkdownPosition(doc(`${prefix}a`), note).kind).not.toBe('exact')
})

it('preserves the first selection through storage and rejects a stale reassignment or deletion', () => {
  const note = DiffCommentSchema.parse({
    id: 'n',
    filePath: 'n.md',
    worktreeId: 'w',
    source: 'markdown',
    body: 'note',
    lineNumber: 5,
    side: 'modified',
    createdAt: 1,
    selectedText: 'Two',
    markdownAnchor: {
      ...target(['Two'], 'Two').anchorContext,
      original: { quote: 'One', startLine: 1, endLine: 1 }
    }
  })
  expect(note.markdownAnchor?.original).toEqual({ quote: 'One', startLine: 1, endLine: 1 })
  const delivered = DiffCommentDeliverySnapshotSchema.parse(note)
  expect(delivered.markdownAnchor).toEqual(note.markdownAnchor)
  const moved = { ...note, markdownAnchor: { ...note.markdownAnchor, prefix: 'another location' } }
  expect(applyDiffCommentWrite([moved], { deliveredDiffCommentSnapshots: [delivered] })).toEqual([
    moved
  ])
  expect(applyDiffCommentWrite([note], { deliveredDiffCommentSnapshots: [delivered] })).toEqual([])
  const edited = { ...note, body: 'edited' }
  expect(() => mergeDiffCommentMutation([note], [edited], [{ ...note, lineNumber: 9 }])).toThrow()
  expect(() => mergeDiffCommentMutation([note], [edited], [])).toThrow()
  expect(mergeDiffCommentMutation([note], [edited], [note])).toEqual([edited])
})

it('uses neighboring paragraphs when the whole context repeats inside two identical blocks', () => {
  const padding = 'x'.repeat(64)
  const paragraph = `${padding}target${padding}`
  const note = target([paragraph, paragraph], 'target')
  expect(resolveMarkdownPosition(doc(paragraph, paragraph), note)).toEqual({
    kind: 'exact',
    segments: [{ blockIndex: 1, start: 64, end: 70 }]
  })
  expect(resolveMarkdownPosition(doc(paragraph), note).kind).toBe('ambiguous')
})
