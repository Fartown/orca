import { isOpenNote } from '../../../../../shared/markdown-reader/note-thread'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { MarkdownPositionState } from '../../markdown-review-anchor-recovery/review-anchor-position'
import type { ReaderNotes, ReaderSession } from '../reader-session'

export type NoteGroup = 'open' | 'resolved' | 'outdated'

const LOST: ReadonlySet<MarkdownPositionState> = new Set([
  'missing',
  'deleted',
  'rewritten',
  'ambiguous'
])

export function noteGroup(
  note: Pick<DiffComment, 'resolved'>,
  state: MarkdownPositionState | undefined
): NoteGroup {
  if (!isOpenNote(note)) {
    return 'resolved'
  }
  return state && LOST.has(state) ? 'outdated' : 'open'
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

/** Goes to the next note that waits, or to the one before. */
export function stepNote(session: ReaderSession, step: 1 | -1): void {
  const { view, activeNoteId } = session.getSnapshot()
  if (!view?.notes) {
    return
  }
  const { states, scrollTo } = view.notes
  const waiting = notesInOrder(view.notes).filter(
    (note) => noteGroup(note, states.get(note.id)) === 'open'
  )
  const at = waiting.findIndex(({ id }) => id === activeNoteId)
  const next = waiting[at === -1 ? (step === 1 ? 0 : waiting.length - 1) : at + step]
  if (next) {
    session.showNote(next.id)
    scrollTo(next)
  }
}
