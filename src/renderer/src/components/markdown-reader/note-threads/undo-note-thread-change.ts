import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { NoteThreadChange } from '../../../../../shared/markdown-reader/note-thread'
import { applyNoteThreadChanges } from '../../../../../shared/markdown-reader/note-thread-changes'

function withSent(note: DiffComment, was: DiffComment): DiffComment {
  return was.sentAt && !note.sentAt && note.body === was.body
    ? { ...note, sentAt: was.sentAt, ...(was.sentTo && { sentTo: was.sentTo }) }
    : note
}

/** Takes back one unsaved step and leaves what arrived since; `was` is the note before that step. */
export function undoNoteThreadChange(
  note: DiffComment,
  was: DiffComment,
  change: NoteThreadChange
): DiffComment {
  switch (change.type) {
    case 'reply':
      return withSent(
        applyNoteThreadChanges(
          [note],
          [{ type: 'remove-reply', id: note.id, replyId: change.reply.id }]
        )[0],
        was
      )
    case 'edit-reply': {
      const before = was.replies?.find((reply) => reply.id === change.replyId)
      const replies = note.replies?.map((reply) =>
        before && reply.id === change.replyId && reply.body === change.body ? before : reply
      )
      return withSent(replies ? { ...note, replies } : note, was)
    }
    case 'remove-reply': {
      const before = was.replies?.find((reply) => reply.id === change.replyId)
      const kept = note.replies ?? []
      return !before || kept.some((reply) => reply.id === before.id)
        ? note
        : { ...note, replies: [...kept, before].sort((a, b) => a.createdAt - b.createdAt) }
    }
    case 'resolve':
      return !was.resolved && note.resolved?.at === change.resolution.at
        ? applyNoteThreadChanges([note], [{ type: 'reopen', ids: [note.id] }])[0]
        : note
    case 'reopen':
      return was.resolved && !note.resolved ? { ...note, resolved: was.resolved } : note
    case 'sent': {
      if (was.sentAt || note.sentAt !== change.at) {
        return note
      }
      const { sentAt: _sentAt, sentTo: _sentTo, ...unsent } = note
      return unsent
    }
  }
}
