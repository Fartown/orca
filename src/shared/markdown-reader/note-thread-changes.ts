import type { DiffComment } from '../file-review/diff-comment-types'
import { matchesDeliveredDiffComment } from './delivered-note'
import {
  NOTE_REPLIES_MAX,
  type NoteReply,
  type NoteThread,
  type NoteThreadChange,
  type SentNote
} from './note-thread'

function withoutThread(note: DiffComment): DiffComment {
  const { replies: _replies, resolved: _resolved, sentTo: _sentTo, ...rest } = note
  return rest
}

function unsent(note: DiffComment): DiffComment {
  const { sentAt: _sentAt, sentTo: _sentTo, ...rest } = note
  return rest
}

export function hasNoteThread(note: NoteThread): boolean {
  return Boolean(note.replies?.length || note.resolved)
}

/** Whether anyone but readers of the shared page answered or resolved it. */
export function hasOwnNoteThread(note: NoteThread): boolean {
  return Boolean(
    note.replies?.some((reply) => !reply.fromReader) || (note.resolved && !note.resolved.fromReader)
  )
}

/** What a list write leaves of a note: older clients do not know its thread, so it stays as the host holds it. */
export function keepNoteThread(held: DiffComment, written: DiffComment): DiffComment {
  if (!held.replies && !held.resolved && !held.sentTo) {
    return written.replies || written.resolved || written.sentTo ? withoutThread(written) : written
  }
  return {
    ...withoutThread(written),
    ...(held.replies && { replies: held.replies }),
    ...(held.resolved && { resolved: held.resolved }),
    ...(held.sentTo && written.sentAt === held.sentAt && { sentTo: held.sentTo })
  }
}

/** Whether the note says what was sent, with no word of the user since. */
export function isNoteAsSent(note: DiffComment, sent: SentNote): boolean {
  return (
    matchesDeliveredDiffComment(note, sent) &&
    (note.replies ?? []).every(
      (reply) =>
        reply.author ||
        sent.replies?.some((known) => known.id === reply.id && known.body === reply.body)
    )
  )
}

function withReplies(note: DiffComment, replies: NoteReply[]): DiffComment {
  const { replies: _replies, ...rest } = note
  return replies.length > 0 ? { ...rest, replies } : rest
}

function changeNote(note: DiffComment, change: NoteThreadChange): DiffComment {
  const replies = note.replies ?? []
  switch (change.type) {
    case 'reply': {
      if (
        note.id !== change.id ||
        replies.length >= NOTE_REPLIES_MAX ||
        replies.some((reply) => reply.id === change.reply.id)
      ) {
        return note
      }
      const replied = withReplies(note, [...replies, change.reply])
      // The agent has not seen what the user adds; it knows what it wrote itself.
      return change.reply.author ? replied : unsent(replied)
    }
    case 'edit-reply': {
      const reply = replies.find((one) => one.id === change.replyId)
      if (note.id !== change.id || !reply || reply.body === change.body) {
        return note
      }
      const edited = { ...reply, body: change.body, updatedAt: change.at }
      const next = withReplies(
        note,
        replies.map((one) => (one === reply ? edited : one))
      )
      return reply.author ? next : unsent(next)
    }
    case 'remove-reply':
      return note.id === change.id && replies.some((reply) => reply.id === change.replyId)
        ? withReplies(
            note,
            replies.filter((reply) => reply.id !== change.replyId)
          )
        : note
    case 'resolve':
      return change.ids.includes(note.id) && !note.resolved
        ? { ...note, resolved: change.resolution }
        : note
    case 'reopen': {
      if (!change.ids.includes(note.id) || !note.resolved) {
        return note
      }
      const { resolved: _resolved, ...open } = note
      return open
    }
    case 'sent': {
      const sent = change.notes.find((one) => one.id === note.id)
      return sent && !note.sentAt && isNoteAsSent(note, sent)
        ? { ...note, sentAt: change.at, ...(change.to && { sentTo: change.to }) }
        : note
    }
  }
}

/** Applies each step to the notes as they are; one that finds its note gone, or is repeated, changes nothing. */
export function applyNoteThreadChanges(
  notes: readonly DiffComment[],
  changes: readonly NoteThreadChange[]
): DiffComment[] {
  return notes.map((note) => changes.reduce(changeNote, note))
}

/** Whether the notes a host answered with show the step. */
export function showsNoteThreadChange(
  notes: readonly DiffComment[],
  change: NoteThreadChange
): boolean {
  const find = (id: string): DiffComment | undefined => notes.find((note) => note.id === id)
  switch (change.type) {
    case 'reply':
      return Boolean(find(change.id)?.replies?.some((reply) => reply.id === change.reply.id))
    case 'edit-reply':
      return Boolean(
        find(change.id)?.replies?.some(
          (reply) => reply.id === change.replyId && reply.body === change.body
        )
      )
    case 'remove-reply':
      return !find(change.id)?.replies?.some((reply) => reply.id === change.replyId)
    case 'resolve':
      return change.ids.every((id) => Boolean(find(id)?.resolved))
    case 'reopen':
      return change.ids.every((id) => !find(id)?.resolved)
    case 'sent':
      return change.notes.every((sent) => {
        const note = find(sent.id)
        return !note || !isNoteAsSent(note, sent) || Boolean(note.sentAt)
      })
  }
}
