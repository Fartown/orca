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
  expect(mergeDiffCommentMutation([note], [edited], [{ ...note, lineNumber: 9 }])).toEqual([edited])
  expect(mergeDiffCommentMutation([note], [edited], [])).toEqual([edited])
  expect(mergeDiffCommentMutation([note], [edited], [note])).toEqual([edited])
})

it.each([63, 64])('checks complete neighbors after trimming a %i-character edge', (length) => {
  const padding = 'x'.repeat(length)
  const paragraph = `${padding}target${padding}`
  const note = target([paragraph, paragraph], 'target')
  expect(resolveMarkdownPosition(doc(paragraph, paragraph), note)).toEqual({
    kind: 'exact',
    segments: [{ blockIndex: 1, start: length, end: length + 6 }]
  })
  expect(resolveMarkdownPosition(doc(paragraph), note).kind).toBe('ambiguous')
})

it('rejects a surviving duplicate when short excerpts match but full neighbors disagree', () => {
  const group = (name: string) => [name + '甲'.repeat(64), '下载', '乙'.repeat(64) + name]
  const original = [...group('年报'), ...group('月报')]
  const note = target(original, '下载')
  expect(resolveMarkdownPosition(doc(...original), note)).toEqual({
    kind: 'exact',
    segments: [{ blockIndex: 4, start: 0, end: 2 }]
  })
  expect(resolveMarkdownPosition(doc(...group('年报')), note).kind).toBe('ambiguous')
})

it('distinguishes two occurrences within a single paragraph, including legacy excerpts', () => {
  const original = ['申请通过 审核通过']
  const note = target(original, '通过')
  const expected = { kind: 'exact', segments: [{ blockIndex: 0, start: 7, end: 9 }] }
  expect(resolveMarkdownPosition(doc(...original), note)).toEqual(expected)
  expect(
    resolveMarkdownPosition(doc(...original), { quote: '通过', anchorContext: { prefix: '审核' } })
  ).toEqual(expected)
  expect(resolveMarkdownPosition(doc('申请通过'), note).kind).not.toBe('exact')
})

it('retains a heading and two external excerpts from before adjacent digests were available', () => {
  const original = ['# First', 'Same sentence.', '# Second', 'Same sentence.', 'End.']
  const saved = target(original, 'Same sentence.')
  const legacy = {
    ...saved,
    anchorContext: {
      ...saved.anchorContext,
      before: undefined,
      after: undefined,
      prefix: '# Second'
    }
  }
  expect(resolveMarkdownPosition(doc(...original), legacy)).toEqual({
    kind: 'exact',
    segments: [{ blockIndex: 3, start: 0, end: 14 }]
  })
  expect(resolveMarkdownPosition(doc(...original.slice(0, 3), 'End.'), legacy).kind).not.toBe(
    'exact'
  )
})

it('keeps an indistinguishable selection ambiguous if an identical group is removed', () => {
  const group = ['A'.repeat(64), '下载', 'B'.repeat(64)]
  const original = [...group, ...group]
  const note = target(original, '下载')
  expect(note.anchorContext.ambiguousAtCapture).toBe(true)
  expect(resolveMarkdownPosition(doc(...original), note)).toEqual({ kind: 'ambiguous' })
  expect(resolveMarkdownPosition(doc(...group), note)).toEqual({ kind: 'ambiguous' })
})

it('keeps the original paragraph when a lookalike shares both 64-character excerpts', () => {
  const passage = `${'甲'.repeat(64)}下载${'乙'.repeat(64)}`
  const original = `年报${passage}`
  const other = `月报${passage}`
  const note = target([original], '下载')
  expect(resolveMarkdownPosition(doc(other), note).kind).toBe('missing')
  expect(resolveMarkdownPosition(doc(other, original), note)).toEqual({
    kind: 'exact',
    segments: [{ blockIndex: 1, start: 66, end: 68 }]
  })
})

it('verifies the original paragraph boundaries even when flattened text and endpoints agree', () => {
  const original = ['甲', '乙', '丙 丁', '戊']
  const note = target(original, '甲 乙 丙 丁 戊')
  expect(resolveMarkdownPosition(doc('甲', '乙 丙', '丁', '戊'), note).kind).toBe('edited')
  expect(resolveMarkdownPosition(doc('引言', ...original), note).kind).toBe('exact')
})

it('does not confuse a repeated selection within one paragraph with a surviving copy', () => {
  const block = '通过甲，通过乙'
  const local = target([block], '通过')
  expect(resolveMarkdownPosition(doc(block, '文末'), local)).toEqual({
    kind: 'exact',
    segments: [{ blockIndex: 0, start: 4, end: 6 }]
  })
  const copied = target([block, block], '通过')
  expect(resolveMarkdownPosition(doc(block, '文末'), copied).kind).toBe('ambiguous')
})

it('keeps a repeated passage whose neighbors are the same when text beyond them changes', () => {
  const orders = ['# Orders', 'Retry three times', 'Timeout 30 s Out of stock 30 s']
  const refunds = ['# Refunds', 'Retry three times', 'Timeout 30 s Out of money 30 s']
  const note = target([...orders, ...refunds, '# Flow', 'Not at night.'], '30 s')
  const at = (blockIndex: number) => ({
    kind: 'exact',
    segments: [{ blockIndex, start: 26, end: 30 }]
  })
  expect(resolveMarkdownPosition(doc(...orders, ...refunds, '# Flow', 'Later.'), note)).toEqual(
    at(5)
  )
  expect(
    resolveMarkdownPosition(doc('# New', ...orders, ...refunds, '# Flow', 'Not at night.'), note)
  ).toEqual(at(6))
  // The section is gone, or both sides of the excerpt changed: it could be either.
  expect(resolveMarkdownPosition(doc(...orders, '# Flow', 'Not at night.'), note).kind).toBe(
    'ambiguous'
  )
  expect(
    resolveMarkdownPosition(doc('# Other', ...refunds.slice(1), '# Flow', 'Later.'), note).kind
  ).toBe('ambiguous')
})

it('keeps a comment on its passage after small edits, and never guesses between two', () => {
  const web = '网页端的缓存时间是 30 秒，到期重取'
  const app = '桌面端的缓存时间是 60 秒，到期重取'
  const edited = web.replace('30', '45')
  const note = target(['# 缓存', '前言', web, app], web)
  const at = (...texts: string[]) => resolveMarkdownPosition(doc(...texts), note)
  expect(at('# 缓存', '换了的前言', edited, app)).toEqual({
    kind: 'edited',
    segments: [{ blockIndex: 2, start: 0, end: edited.length }]
  })
  // Its neighbor is still itself, and says nearly the same.
  expect(at('# 缓存', '换了的前言', app).kind).toBe('missing')
  expect(at('# 缓存', '换了的前言', edited, web.replace('网页', '手机')).kind).toBe('ambiguous')
  expect(at('# 别的标题', '换了的前言', edited, app).kind).toBe('missing')
})

it('finds a row of a table again only by its own words', () => {
  const row = '网页端缓存 30 秒到期重取'
  const table = (text: string) =>
    buildMarkdownAnchorDocumentIndex([{ text, startLine: 1, endLine: 4, isTable: true }])
  const old = table(`${row} 桌面端缓存 60 秒到期重取`)
  const note = { quote: row, anchorContext: captureMarkdownPosition(old, 0, row.length) }
  const kindIn = (text: string) => resolveMarkdownPosition(table(text), note).kind
  expect(kindIn(`${row} 桌面端缓存 90 秒到期重取`)).toBe('edited')
  expect(kindIn('网页端缓存 45 秒到期重取 桌面端缓存 60 秒到期重取')).toBe('missing')
})
