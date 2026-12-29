import {
  captureShareCommentBlock,
  captureShareCommentSelection,
  placeShareComment,
  ShareCommentPage
} from '../share-comment-anchors'
import type { ShareCommentDraft } from '../share-viewer-comments-state'

/** The same words, on the lines they have in the document that came while the comment was written. */
export function draftWhereItIsNow(
  body: HTMLElement,
  draft: ShareCommentDraft
): ShareCommentDraft | null {
  const page = new ShareCommentPage(body)
  const placement = placeShareComment(page, draft)
  // It goes on quoting what was selected.
  if (placement.kind === 'text' && placement.isEdited) {
    return draft
  }
  if (placement.kind === 'block') {
    return captureShareCommentBlock(placement.block)
  }
  const first = placement.kind === 'text' ? placement.ranges[0] : undefined
  const last = placement.kind === 'text' ? placement.ranges.at(-1) : undefined
  if (!first || !last) {
    return null
  }
  const range = document.createRange()
  range.setStart(first.startContainer, first.startOffset)
  range.setEnd(last.endContainer, last.endOffset)
  return captureShareCommentSelection(page, range)
}
