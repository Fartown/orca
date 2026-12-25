import { nodesByQuote } from '@/markdown-embed-blocks/rich-text/quoted-nodes'
import { seenTextOf } from '@/markdown-embed-blocks/rich-text/seen-text'
import { markdownNoteAnchor } from '../../../../shared/markdown-review-anchor-recovery/markdown-note'
import { richMarkdownAnnotationHighlightPluginKey } from '../editor/rich-markdown/review/rich-markdown-annotation-highlight'
import { getRichMarkdownCommentBlocks } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import { isRichMarkdownVisibleBlockStart } from '../editor/rich-markdown/review/rich-markdown-visible-text-map'
import {
  captureMarkdownPosition,
  resolveMarkdownPosition,
  type MarkdownPositionResult
} from './markdown-position'
import { pickCopy, wordsAround } from './wordless-copies'
import type { Editor } from '@tiptap/react'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import type { RichMarkdownCommentBlock } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import {
  buildMarkdownAnchorDocumentIndex,
  normalizeMarkdownAnchorText,
  type MarkdownAnchorBlock,
  type MarkdownAnchorDocumentIndex,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-document'

export type MarkdownReviewSourceRange = {
  from: number
  to: number
}

export type PreparedRichMarkdownBlock = {
  block: RichMarkdownCommentBlock
  anchorBlock: MarkdownAnchorBlock
  charRanges: (MarkdownReviewSourceRange | null)[]
}

type Doc = Editor['state']['doc']
type Words = { items: PreparedRichMarkdownBlock[]; docIndex: MarkdownAnchorDocumentIndex }

export type RichMarkdownPosition = {
  kind: MarkdownPositionResult['kind']
  ranges: MarkdownReviewSourceRange[]
}

export type PreparedRichMarkdownDocument = Words & {
  doc: Doc
  /** With a whole list or quote as one block, the way notes used to be saved here. */
  inWholeBlocks: () => Words
  positions: Map<string, RichMarkdownPosition>
}

const preparedBlocksCache = new WeakMap<
  readonly RichMarkdownCommentBlock[],
  PreparedRichMarkdownDocument
>()

/** Each paragraph of a list, a quote or a column, and a whole table, like the blocks of the preview. */
const isPreviewBlock = (node: Doc): boolean =>
  node.type.spec.tableRole === 'table' || isRichMarkdownVisibleBlockStart(node)

function wordsIn(
  doc: Doc,
  blocks: readonly RichMarkdownCommentBlock[],
  isBlock: (node: Doc) => boolean,
  forEachSeenText: ReturnType<typeof seenTextOf>
): Words {
  const items: PreparedRichMarkdownBlock[] = []
  const headings: MarkdownAnchorBlock[] = []
  let top = 0
  doc.descendants((node, pos) => {
    if (!isBlock(node)) {
      return true
    }
    while (top + 1 < blocks.length && blocks[top + 1]!.from <= pos + 1) {
      top += 1
    }
    const block = { ...blocks[top]!, from: pos + 1, to: pos + node.nodeSize }
    const anchorBlock = { startLine: block.startLine, endLine: block.endLine, text: '' }
    items.push({ block, anchorBlock, charRanges: [] })
    if (node.type.name === 'heading') {
      headings.push(anchorBlock)
    }
    return false
  })
  let at = 0
  let pendingSpace = false
  forEachSeenText(0, doc.content.size, (segment) => {
    while (at + 1 < items.length && segment.from >= items[at + 1]!.block.from - 1) {
      at += 1
      pendingSpace = false
    }
    const { anchorBlock, charRanges } = items[at]!
    for (let index = 0; index < segment.text.length; index += 1) {
      const ch = segment.text.charAt(index)
      if (/\s/.test(ch)) {
        pendingSpace = anchorBlock.text.length > 0
        continue
      }
      if (pendingSpace) {
        anchorBlock.text += ' '
        charRanges.push(null)
        pendingSpace = false
      }
      anchorBlock.text += ch
      charRanges.push(
        segment.kind === 'separator'
          ? null
          : segment.kind === 'read-only-atom'
            ? { from: segment.from, to: segment.to }
            : { from: segment.from + index, to: segment.from + index + 1 }
      )
    }
  })
  for (const heading of headings) {
    heading.headingText = heading.text
  }
  return { items, docIndex: buildMarkdownAnchorDocumentIndex(items.map((x) => x.anchorBlock)) }
}

export function getPreparedRichMarkdownDocument(
  editor: Editor,
  blocks: readonly RichMarkdownCommentBlock[]
): PreparedRichMarkdownDocument {
  const { doc } = editor.state
  const cached = preparedBlocksCache.get(blocks)
  if (cached && cached.doc === doc) {
    return cached
  }
  const forEachSeenText = seenTextOf(doc)
  let whole: Words | undefined
  const next: PreparedRichMarkdownDocument = {
    doc,
    ...wordsIn(doc, blocks, isPreviewBlock, forEachSeenText),
    inWholeBlocks: () => (whole ??= wordsIn(doc, blocks, () => true, forEachSeenText)),
    positions: new Map()
  }
  preparedBlocksCache.set(blocks, next)
  return next
}

export function resolveCachedRichMarkdownAnchor(
  prepared: PreparedRichMarkdownDocument,
  comment: DiffComment,
  markdownSourceLineOffset: number
): RichMarkdownPosition {
  const evidence = markdownNoteAnchor(comment)
  const key = JSON.stringify([
    markdownSourceLineOffset,
    comment.lineNumber,
    comment.selectedText,
    evidence
  ])
  const existing = prepared.positions.get(key)
  if (existing) {
    return existing
  }
  const positionIn = ({ items, docIndex }: Words): RichMarkdownPosition => {
    const result = resolveMarkdownPosition(docIndex, {
      quote: comment.selectedText,
      anchorContext: evidence
    })
    const ranges = 'segments' in result ? segmentsToSourceRanges(items, result.segments) : []
    return { kind: result.kind, ranges }
  }
  let position = positionIn(prepared)
  if (position.kind !== 'exact' && evidence?.block) {
    const inWhole = positionIn(prepared.inWholeBlocks())
    position = inWhole.kind === 'exact' ? inWhole : position
  }
  prepared.positions.set(key, position)
  return position
}

/** Where the drawing, page or picture is that a note is on: it has no words to find it by. */
export function rangeWithoutWords(
  { doc, items, docIndex }: PreparedRichMarkdownDocument,
  comment: DiffComment,
  markdownSourceLineOffset: number
): MarkdownReviewSourceRange | 'ambiguous' | null {
  const { selectedText, lineNumber, startLine = lineNumber } = comment
  const saved = markdownNoteAnchor(comment)
  const alike = saved?.digest
    ? undefined
    : nodesByQuote(doc).get(normalizeMarkdownAnchorText(selectedText ?? ''))
  if (!alike) {
    return null
  }
  const itemAround = ({ from, to }: MarkdownReviewSourceRange): number =>
    items.findIndex(({ block }) => block.from <= from + 1 && to <= block.to)
  const isOnItsLines = (range: MarkdownReviewSourceRange): boolean => {
    const block = items[itemAround(range)]?.block
    return (
      block !== undefined &&
      block.startLine + markdownSourceLineOffset <= startLine &&
      lineNumber <= block.endLine + markdownSourceLineOffset
    )
  }
  return (
    pickCopy(alike, saved, isOnItsLines, (range) => wordsAround(docIndex, itemAround(range))) ??
    'ambiguous'
  )
}

export function posAtNormalizedOffset(prepared: PreparedRichMarkdownBlock, offset: number): number {
  const { charRanges, block } = prepared
  for (let index = Math.max(0, offset); index < charRanges.length; index += 1) {
    const range = charRanges[index]
    if (range) {
      return range.from
    }
  }
  for (let index = Math.min(offset, charRanges.length - 1); index >= 0; index -= 1) {
    const range = charRanges[index]
    if (range) {
      return range.from
    }
  }
  return block.from
}

function segmentsToSourceRanges(
  items: readonly PreparedRichMarkdownBlock[],
  segments: readonly MarkdownAnchorSegment[]
): MarkdownReviewSourceRange[] {
  const ranges: MarkdownReviewSourceRange[] = []
  let rangeFrom: number | null = null
  let rangeTo: number | null = null

  for (const seg of segments) {
    const item = items[seg.blockIndex]
    if (!item) {
      continue
    }
    for (let index = seg.start; index < seg.end; index += 1) {
      const charRange = item.charRanges[index]
      if (!charRange) {
        continue
      }
      if (rangeFrom === null || rangeTo === null) {
        rangeFrom = charRange.from
        rangeTo = charRange.to
      } else if (charRange.from <= rangeTo) {
        rangeTo = Math.max(rangeTo, charRange.to)
      } else {
        ranges.push({ from: rangeFrom, to: rangeTo })
        rangeFrom = charRange.from
        rangeTo = charRange.to
      }
    }
  }

  if (rangeFrom !== null && rangeTo !== null) {
    ranges.push({ from: rangeFrom, to: rangeTo })
  }
  return ranges
}

export function captureRichMarkdownPosition(
  editor: Editor,
  target: { from: number; to: number; selectedText: string }
) {
  const prepared = getPreparedRichMarkdownDocument(editor, getRichMarkdownCommentBlocks(editor))
  const { docIndex } = prepared
  let start = -1,
    end = -1
  for (const span of docIndex.spans) {
    const item = prepared.items[span.blockIndex]!
    if (item.block.to < target.from || item.block.from > target.to) {
      continue
    }
    for (const [index, range] of item.charRanges.entries()) {
      if (!range || range.to <= target.from || range.from >= target.to) {
        continue
      }
      if (start < 0) {
        start = span.from + index
      }
      end = span.from + index + 1
    }
  }
  if (
    start < 0 ||
    docIndex.fullText.slice(start, end) !== normalizeMarkdownAnchorText(target.selectedText)
  ) {
    return undefined
  }
  return captureMarkdownPosition(docIndex, start, end)
}

export function captureRichMarkdownPositionInput(
  editor: Editor | null,
  target: {
    from: number
    to: number
    selectedText: string
    lineNumber: number
    startLine?: number
  },
  offset: number
) {
  const live = editor && !editor.isDestroyed ? editor : null
  // What is marked in the document went along with what changed while the note was written.
  const marked = live && richMarkdownAnnotationHighlightPluginKey.getState(live.state)?.activeRange
  const { from, to } = marked ?? target
  const blocks =
    live && marked
      ? getRichMarkdownCommentBlocks(live).filter((block) => block.to > from && block.from < to)
      : []
  const startLine = blocks[0]?.startLine ?? target.startLine ?? target.lineNumber
  const lineNumber = blocks.at(-1)?.endLine ?? target.lineNumber
  return {
    startLine: startLine === lineNumber ? undefined : startLine + offset,
    lineNumber: lineNumber + offset,
    selectedText: target.selectedText,
    markdownAnchor: live ? captureRichMarkdownPosition(live, { ...target, from, to }) : undefined
  }
}
