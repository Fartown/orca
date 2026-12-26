import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { linesAcross, matchesPreviewDraft, readMarkdownPreviewSelection } from './preview-document'

type Place = {
  root: HTMLElement | null
  blockKey: string
  /** Of the document. */
  content: string
  /** Of a block without words. */
  quote?: string
}

/** What a note that is being written was started on. */
export type NoteDraft = {
  key: string
  content: string
  quote?: string
  target: ReturnType<typeof readMarkdownPreviewSelection>
  operationId: string
}

export function startNoteDraft(key: string, place: Place, selectedText?: string): NoteDraft {
  const { root, blockKey, content, quote } = place
  const target =
    readMarkdownPreviewSelection(root, blockKey, selectedText) ??
    // Text that goes on past the block.
    (selectedText ? readMarkdownPreviewSelection(root, undefined, selectedText) : null)
  return { key, content, quote, target, operationId: createNonSecureContextUuid() }
}

/** Whether the block still says what the note was started on. */
export function isOnItsText(draft: NoteDraft, place: Place): boolean {
  const { content, quote, target } = draft
  if (content === place.content) {
    return true
  }
  return isOverBlocks(target)
    ? linesAcross(place.root, target) !== null
    : target
      ? matchesPreviewDraft(place.root, place.blockKey, target)
      : quote === place.quote
}

const isOverBlocks = (target: NoteDraft['target']): target is NonNullable<NoteDraft['target']> =>
  target !== null && !target.offsets

/** Its lines when it is on more than the block it is written at. */
export function linesOverBlocks(
  { content, target }: NoteDraft,
  place: Place
): { startLine?: number; lineNumber: number } | null {
  if (!isOverBlocks(target)) {
    return null
  }
  const { startLine, lineNumber } = target
  return content === place.content ? { startLine, lineNumber } : linesAcross(place.root, target)
}

export function sayPositionIsNotSaved(): void {
  toast.error(
    translate(
      'markdownReviewAnchorRecovery.failed',
      'Position not saved. Check the comment and select the text again.'
    )
  )
}
