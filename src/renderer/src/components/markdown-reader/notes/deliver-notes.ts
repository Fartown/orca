import { appStoreActions } from '@/store/actions'
import type { DiffCommentOwner } from '@/store/slices/diff-comments/diff-comment-owner'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'

/** What an agent received: notes on code are done with, those on a document stay and say that they are sent. */
export function deliverNotes(
  owner: DiffCommentOwner | null,
  notes: readonly DiffComment[],
  to?: string
): void {
  if (!owner) {
    return
  }
  const isOnDocument = (note: DiffComment): boolean => note.source === 'markdown'
  const onDocuments = notes.filter(isOnDocument)
  const onCode = notes.filter((note) => !isOnDocument(note))
  if (onDocuments.length > 0) {
    void appStoreActions.markMarkdownNotesSent(owner, onDocuments, to)
  }
  if (onCode.length > 0) {
    void appStoreActions.clearDeliveredDiffComments(owner, onCode)
  }
}
