import type { Editor } from '@tiptap/react'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { translate } from '@/i18n/i18n'
import type { RichMarkdownCommentBlock } from '../editor/rich-markdown/review/rich-markdown-comment-blocks'
import type { RichMarkdownReviewNotePosition } from '../editor/rich-markdown/review/rich-markdown-review-note-layout'
import {
  getPreparedRichMarkdownDocument,
  rangeWithoutWords,
  resolveCachedRichMarkdownAnchor,
  type MarkdownReviewSourceRange
} from './rich-markdown-anchor-document'
import { hiddenMarkdownNode } from './markdown-visibility'
import type { MarkdownPositionResult } from './markdown-position'

export type { MarkdownReviewSourceRange } from './rich-markdown-anchor-document'
export type MarkdownReviewScrollTarget = MarkdownReviewSourceRange & { pulse: boolean }
export type MarkdownPositionState = MarkdownPositionResult['kind'] | 'hidden'
type Options = {
  editor: Editor
  comment: DiffComment
  blocks: readonly RichMarkdownCommentBlock[]
  markdownSourceLineOffset: number
}

/** The words that were commented are in the text, maybe with small edits. */
export const isMarkdownNoteThere = (kind: MarkdownPositionState | undefined): boolean =>
  kind === 'exact' || kind === 'edited'

function hidden(editor: Editor, pos: number): boolean {
  const { node } = editor.view.domAtPos(pos)
  return hiddenMarkdownNode(node, editor.view.dom)
}

export type LocatedMarkdownNote = {
  kind: MarkdownPositionState
  ranges: MarkdownReviewSourceRange[]
  /** What was found is a whole block that has no words of its own to mark. */
  isBlock?: boolean
}

export function locateMarkdownNote({
  editor,
  comment,
  blocks,
  markdownSourceLineOffset
}: Options): LocatedMarkdownNote {
  const prepared = getPreparedRichMarkdownDocument(editor, blocks)
  const block = rangeWithoutWords(prepared, comment, markdownSourceLineOffset)
  if (block === 'ambiguous') {
    return { kind: block, ranges: [] }
  }
  if (block) {
    const node = editor.view.nodeDOM(block.from)
    return node && hiddenMarkdownNode(node, editor.view.dom)
      ? { kind: 'hidden', ranges: [] }
      : { kind: 'exact', ranges: [block], isBlock: true }
  }
  const position = resolveCachedRichMarkdownAnchor(prepared, comment, markdownSourceLineOffset)
  return position.ranges.some(({ from, to }) => hidden(editor, from) || hidden(editor, to - 1))
    ? { kind: 'hidden', ranges: [] }
    : position
}

export function resolveMarkdownReviewHighlightRanges(
  options: Options
): (MarkdownReviewSourceRange & { isResolved?: boolean })[] {
  const { kind, ranges, isBlock } = locateMarkdownNote(options)
  if (!isMarkdownNoteThere(kind) || isBlock) {
    return []
  }
  return options.comment.resolved ? ranges.map((range) => ({ ...range, isResolved: true })) : ranges
}

export function resolveMarkdownReviewScrollTarget(
  options: Options
): MarkdownReviewScrollTarget | null {
  const { kind, ranges } = locateMarkdownNote(options)
  if (!ranges.length) {
    return null
  }
  return { from: ranges[0]!.from, to: ranges.at(-1)!.to, pulse: isMarkdownNoteThere(kind) }
}

export function resolveMarkdownReviewAnchorPosition(
  options: Options & { containerRect: DOMRect; scrollTop: number }
): RichMarkdownReviewNotePosition {
  const { comment, editor, containerRect, scrollTop } = options
  const { kind, ranges } = locateMarkdownNote(options)
  if (ranges.length) {
    try {
      const top = editor.view.coordsAtPos(ranges[0]!.from).top - containerRect.top + scrollTop
      if (kind === 'exact') {
        return { comment, top }
      }
      return { comment, top, anchorUnresolved: true, anchorState: kind }
    } catch {
      return { comment, top: 0, anchorUnresolved: true, anchorState: 'hidden' }
    }
  }
  return { comment, top: 0, anchorUnresolved: true, anchorState: kind }
}

export function getMarkdownReviewAnchorLabel(
  unresolved: boolean | undefined,
  state?: MarkdownPositionState
): string | null {
  if (!unresolved) {
    return null
  }
  switch (state) {
    case 'hidden':
      return translate('markdownReviewAnchorRecovery.hidden', 'Original text hidden')
    case 'deleted':
      return translate('markdownReviewAnchorRecovery.deleted', 'Original text deleted')
    case 'edited':
      return translate('markdownReviewAnchorRecovery.edited', 'Original text edited')
    case 'rewritten':
      return translate('markdownReviewAnchorRecovery.rewritten', 'Original text rewritten')
    case 'ambiguous':
      return translate('markdownReviewAnchorRecovery.ambiguous', 'Multiple possible matches')
    case 'missing':
      return translate('markdownReviewAnchorRecovery.missing', 'Original text not found')
    case 'exact':
      return null
    case undefined:
      return translate('markdownReviewAnchorRecovery.originalTextChanged', 'Original text changed')
  }
}
