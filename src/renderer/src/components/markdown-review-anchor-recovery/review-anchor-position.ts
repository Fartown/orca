import type { Editor } from '@tiptap/react'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { translate } from '@/i18n/i18n'
import type { RichMarkdownCommentBlock } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import type { RichMarkdownReviewNotePosition } from '../editor/rich-markdown/review/rich-markdown-review-note-layout'
import {
  getPreparedRichMarkdownDocument,
  posAtNormalizedOffset,
  resolveCachedRichMarkdownAnchor,
  segmentsToSourceRanges,
  type MarkdownReviewSourceRange
} from './rich-markdown-anchor-document'

export type { MarkdownReviewSourceRange } from './rich-markdown-anchor-document'

export type MarkdownReviewScrollTarget = MarkdownReviewSourceRange & {
  /** True only for exact text matches so stale/fallback anchors scroll without misleading highlights. */
  pulse: boolean
}

function measureTopAtPos(
  editor: Editor,
  pos: number,
  containerRect: DOMRect,
  scrollTop: number
): number | null {
  try {
    const coordinates = editor.view.coordsAtPos(
      Math.max(1, Math.min(pos, editor.state.doc.content.size))
    )
    return coordinates.top - containerRect.top + scrollTop
  } catch {
    return null
  }
}

export function resolveMarkdownReviewHighlightRanges({
  editor,
  comment,
  blocks,
  markdownSourceLineOffset
}: {
  editor: Editor
  comment: DiffComment
  blocks: readonly RichMarkdownCommentBlock[]
  markdownSourceLineOffset: number
}): MarkdownReviewSourceRange[] {
  if (!comment.selectedText?.trim()) {
    return []
  }
  const prepared = getPreparedRichMarkdownDocument(editor, blocks)
  const resolution = resolveCachedRichMarkdownAnchor(prepared, comment, markdownSourceLineOffset)
  if (resolution.kind !== 'exact') {
    return []
  }
  return segmentsToSourceRanges(prepared.items, resolution.segments)
}

export function resolveMarkdownReviewScrollTarget({
  editor,
  comment,
  blocks,
  markdownSourceLineOffset
}: {
  editor: Editor
  comment: DiffComment
  blocks: readonly RichMarkdownCommentBlock[]
  markdownSourceLineOffset: number
}): MarkdownReviewScrollTarget | null {
  const prepared = getPreparedRichMarkdownDocument(editor, blocks)
  const resolution = resolveCachedRichMarkdownAnchor(prepared, comment, markdownSourceLineOffset)

  if (resolution.kind === 'exact') {
    const ranges = segmentsToSourceRanges(prepared.items, resolution.segments)
    if (ranges.length === 0) {
      return null
    }
    return {
      from: Math.min(...ranges.map((range) => range.from)),
      to: Math.max(...ranges.map((range) => range.to)),
      pulse: true
    }
  }

  if (resolution.kind === 'fuzzy') {
    const ranges = segmentsToSourceRanges(prepared.items, [
      { blockIndex: resolution.blockIndex, start: resolution.start, end: resolution.end }
    ])
    if (ranges.length > 0) {
      return {
        from: Math.min(...ranges.map((range) => range.from)),
        to: Math.max(...ranges.map((range) => range.to)),
        pulse: false
      }
    }
    const block = prepared.items[resolution.blockIndex]?.block
    return block ? { from: block.from, to: block.to, pulse: false } : null
  }

  if (resolution.kind === 'block' || resolution.kind === 'nearby') {
    const block = prepared.items[resolution.blockIndex]?.block
    return block ? { from: block.from, to: block.to, pulse: false } : null
  }

  return null
}

export function resolveMarkdownReviewAnchorPosition({
  editor,
  comment,
  blocks,
  containerRect,
  scrollTop,
  markdownSourceLineOffset
}: {
  editor: Editor
  comment: DiffComment
  blocks: readonly RichMarkdownCommentBlock[]
  containerRect: DOMRect
  scrollTop: number
  markdownSourceLineOffset: number
}): RichMarkdownReviewNotePosition {
  const prepared = getPreparedRichMarkdownDocument(editor, blocks)
  const resolution = resolveCachedRichMarkdownAnchor(prepared, comment, markdownSourceLineOffset)

  if (resolution.kind === 'exact') {
    const first = resolution.segments[0]
    const item = first ? prepared.items[first.blockIndex] : undefined
    const anchorPos = item && first ? posAtNormalizedOffset(item, first.start) : undefined
    if (anchorPos !== undefined) {
      const top = measureTopAtPos(editor, anchorPos, containerRect, scrollTop)
      if (top !== null) {
        return { comment, top }
      }
    }
    return { comment, top: 0, anchorUnresolved: true }
  }

  if (resolution.kind === 'block') {
    const item = prepared.items[resolution.blockIndex]
    if (item) {
      const top = measureTopAtPos(editor, item.block.from, containerRect, scrollTop)
      if (top !== null) {
        return { comment, top }
      }
    }
    return { comment, top: 0, anchorUnresolved: true }
  }

  if (resolution.kind === 'fuzzy') {
    const item = prepared.items[resolution.blockIndex]
    if (item) {
      const anchorPos = posAtNormalizedOffset(item, resolution.start)
      const top = measureTopAtPos(editor, anchorPos, containerRect, scrollTop)
      if (top !== null) {
        return { comment, top, anchorUnresolved: true }
      }
    }
    return { comment, top: 0, anchorUnresolved: true }
  }

  if (resolution.kind === 'nearby') {
    const item = prepared.items[resolution.blockIndex]
    if (item) {
      const top = measureTopAtPos(editor, item.block.from, containerRect, scrollTop)
      if (top !== null) {
        return { comment, top, anchorUnresolved: true }
      }
    }
  }

  return { comment, top: 0, anchorUnresolved: true }
}

export function getMarkdownReviewAnchorLabel(unresolved: boolean | undefined): string | null {
  return unresolved
    ? translate('markdownReviewAnchorRecovery.originalTextChanged', 'Original text changed')
    : null
}
