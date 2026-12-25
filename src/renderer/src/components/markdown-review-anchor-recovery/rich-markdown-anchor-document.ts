import { nodesByQuote } from '@/markdown-embed-blocks/rich-text/quoted-nodes'
import { seenTextOf } from '@/markdown-embed-blocks/rich-text/seen-text'
import { markdownNoteAnchor } from '../../../../shared/markdown-review-anchor-recovery/markdown-note'
import { getRichMarkdownCommentBlocks } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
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

export type PreparedRichMarkdownDocument = {
  doc: Editor['state']['doc']
  items: PreparedRichMarkdownBlock[]
  docIndex: MarkdownAnchorDocumentIndex
  resolutions: Map<string, MarkdownPositionResult>
}

const preparedBlocksCache = new WeakMap<
  readonly RichMarkdownCommentBlock[],
  PreparedRichMarkdownDocument
>()

function buildPreparedBlock(
  editor: Editor,
  block: RichMarkdownCommentBlock,
  forEachSeenText: ReturnType<typeof seenTextOf>
): PreparedRichMarkdownBlock {
  const docSize = editor.state.doc.content.size
  const safeFrom = Math.max(0, Math.min(block.from, docSize))
  const safeTo = Math.max(safeFrom, Math.min(block.to, docSize))
  let text = ''
  const charRanges: (MarkdownReviewSourceRange | null)[] = []
  let pendingSpace = false

  // A block starts one place before what is in it, and there may be nothing in it.
  forEachSeenText(Math.max(0, safeFrom - 1), safeTo, (segment) => {
    for (let index = 0; index < segment.text.length; index += 1) {
      const ch = segment.text.charAt(index)
      if (/\s/.test(ch)) {
        if (text.length > 0) {
          pendingSpace = true
        }
        continue
      }
      if (pendingSpace) {
        text += ' '
        charRanges.push(null)
        pendingSpace = false
      }
      text += ch
      charRanges.push(
        segment.kind === 'separator'
          ? null
          : segment.kind === 'read-only-atom'
            ? { from: segment.from, to: segment.to }
            : { from: segment.from + index, to: segment.from + index + 1 }
      )
    }
  })

  const nodeOffset = block.from - 1
  const topNode =
    nodeOffset >= 0 && nodeOffset < docSize ? editor.state.doc.nodeAt(nodeOffset) : null
  const headingText = topNode?.type.name === 'heading' && text ? text : undefined
  const hasContent =
    text.length > 0 || Boolean(topNode && (topNode.isLeaf || topNode.content.size > 0))

  return {
    block,
    anchorBlock: {
      startLine: block.startLine,
      endLine: block.endLine,
      text,
      hasContent,
      ...(headingText ? { headingText } : {})
    },
    charRanges
  }
}

export function getPreparedRichMarkdownDocument(
  editor: Editor,
  blocks: readonly RichMarkdownCommentBlock[]
): PreparedRichMarkdownDocument {
  const cached = preparedBlocksCache.get(blocks)
  if (cached && cached.doc === editor.state.doc) {
    return cached
  }
  const forEachSeenText = seenTextOf(editor.state.doc)
  const items = blocks.map((block) => buildPreparedBlock(editor, block, forEachSeenText))
  const docIndex = buildMarkdownAnchorDocumentIndex(items.map((item) => item.anchorBlock))
  const next: PreparedRichMarkdownDocument = {
    doc: editor.state.doc,
    items,
    docIndex,
    resolutions: new Map()
  }
  preparedBlocksCache.set(blocks, next)
  return next
}

export function resolveCachedRichMarkdownAnchor(
  prepared: PreparedRichMarkdownDocument,
  comment: DiffComment,
  markdownSourceLineOffset: number
): MarkdownPositionResult {
  const evidence = markdownNoteAnchor(comment)
  const key = JSON.stringify([
    markdownSourceLineOffset,
    comment.lineNumber,
    comment.selectedText,
    evidence
  ])
  const existing = prepared.resolutions.get(key)
  if (existing) {
    return existing
  }
  const resolution = resolveMarkdownPosition(prepared.docIndex, {
    quote: comment.selectedText,
    anchorContext: evidence
  })
  prepared.resolutions.set(key, resolution)
  return resolution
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

export function segmentsToSourceRanges(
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
  return {
    startLine: target.startLine === undefined ? undefined : target.startLine + offset,
    lineNumber: target.lineNumber + offset,
    selectedText: target.selectedText,
    markdownAnchor:
      editor && !editor.isDestroyed ? captureRichMarkdownPosition(editor, target) : undefined
  }
}
