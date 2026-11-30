import type { Editor } from '@tiptap/react'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import type { RichMarkdownCommentBlock } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import { forEachRichMarkdownVisibleTextSegment } from '../editor/rich-markdown/review/rich-markdown-visible-text-map'
import {
  buildMarkdownAnchorDocumentIndex,
  resolveMarkdownReviewAnchorInIndex,
  type MarkdownAnchorBlock,
  type MarkdownAnchorDocumentIndex,
  type MarkdownAnchorResolution,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-matcher'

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
  resolutions: Map<string, MarkdownAnchorResolution>
}

const preparedBlocksCache = new WeakMap<
  readonly RichMarkdownCommentBlock[],
  PreparedRichMarkdownDocument
>()

function buildPreparedBlock(
  editor: Editor,
  block: RichMarkdownCommentBlock
): PreparedRichMarkdownBlock {
  const docSize = editor.state.doc.content.size
  const safeFrom = Math.max(0, Math.min(block.from, docSize))
  const safeTo = Math.max(safeFrom, Math.min(block.to, docSize))
  let text = ''
  const charRanges: (MarkdownReviewSourceRange | null)[] = []
  let pendingSpace = false

  forEachRichMarkdownVisibleTextSegment(editor.state.doc, safeFrom, safeTo, (segment) => {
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
    return true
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
  const items = blocks.map((block) => buildPreparedBlock(editor, block))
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
): MarkdownAnchorResolution {
  const key = `${markdownSourceLineOffset}\0${comment.startLine ?? ''}\0${comment.lineNumber}\0${comment.selectedText ?? ''}`
  const existing = prepared.resolutions.get(key)
  if (existing) {
    return existing
  }
  const endLine = Math.max(1, comment.lineNumber - markdownSourceLineOffset)
  const startLine =
    comment.startLine === undefined
      ? undefined
      : Math.max(1, comment.startLine - markdownSourceLineOffset)
  const resolution = resolveMarkdownReviewAnchorInIndex(prepared.docIndex, {
    startLine,
    endLine,
    quote: comment.selectedText
  })
  prepared.resolutions.set(key, resolution)
  return resolution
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
