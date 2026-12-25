import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { matchesPreviewDraft, readMarkdownPreviewSelection } from './preview-document'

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
  const target = readMarkdownPreviewSelection(root, blockKey, selectedText)
  return { key, content, quote, target, operationId: createNonSecureContextUuid() }
}

/** Whether the block still says what the note was started on; tells the reader when it does not. */
export function isStillOnItsText({ content, quote, target }: NoteDraft, place: Place): boolean {
  if (
    content === place.content ||
    (target ? matchesPreviewDraft(place.root, place.blockKey, target) : quote === place.quote)
  ) {
    return true
  }
  toast.error(
    translate(
      'markdownReviewAnchorRecovery.failed',
      'Position not saved. Check the note and select the text again.'
    )
  )
  return false
}
