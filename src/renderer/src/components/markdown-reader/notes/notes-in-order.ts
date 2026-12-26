import { isOpenNote } from '../../../../../shared/markdown-reader/note-thread'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { MarkdownPositionState } from '../../markdown-review-anchor-recovery/review-anchor-position'
import type { ReaderNotes } from '../reader-session'

export type NoteGroup = 'open' | 'resolved' | 'outdated'

const LOST: ReadonlySet<MarkdownPositionState> = new Set([
  'missing',
  'deleted',
  'rewritten',
  'ambiguous'
])

export const isLost = (state: MarkdownPositionState | undefined): boolean =>
  state !== undefined && LOST.has(state)

export function noteGroup(
  note: Pick<DiffComment, 'resolved'>,
  state: MarkdownPositionState | undefined
): NoteGroup {
  if (!isOpenNote(note)) {
    return 'resolved'
  }
  return isLost(state) ? 'outdated' : 'open'
}

/** The notes of a document in the order of their text, those that say the same place in the order they were written. */
export function notesInOrder({ notes, orderOf }: Pick<ReaderNotes, 'notes' | 'orderOf'>) {
  return notes
    .map((note) => ({ note, order: [...orderOf(note), note.createdAt] }))
    .sort((a, b) => {
      const at = a.order.findIndex((value, index) => value !== b.order[index])
      return at === -1 ? 0 : a.order[at]! - (b.order[at] ?? 0)
    })
    .map(({ note }) => note)
}
