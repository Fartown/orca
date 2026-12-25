import type { DiffCommentDeliverySnapshot } from '../file-review/diff-comment-mutation'
import type { DiffComment } from '../file-review/diff-comment-types'

export const NOTE_REPLY_BODY_MAX_LENGTH = 5000
export const NOTE_REPLIES_MAX = 200

export type NoteReply = {
  id: string
  body: string
  /** The agent that wrote it; none when the user did. */
  author?: string
  /** Written on the shared page, by whoever has the link. */
  fromReader?: true
  createdAt: number
  updatedAt?: number
}

export type NoteResolution = {
  at: number
  /** The agent that resolved it; none when the user did. */
  by?: string
  /** Resolved on the shared page. */
  fromReader?: true
}

/** What has happened to a note since it was written. Only `NoteThreadChange` alters it, never a list write. */
export type NoteThread = {
  replies?: NoteReply[]
  resolved?: NoteResolution
  /** Who it was sent to, while `sentAt` is set. */
  sentTo?: string
}

/** A note as it was when it was sent: what was changed or replied to since is not sent. */
export type SentNote = DiffCommentDeliverySnapshot & Pick<NoteThread, 'replies'>

/** One step on the notes a host holds. Hosts apply it to what they have, so writers never overwrite each other. */
export type NoteThreadChange =
  | { type: 'reply'; id: string; reply: NoteReply }
  | { type: 'edit-reply'; id: string; replyId: string; body: string; at: number }
  | { type: 'remove-reply'; id: string; replyId: string }
  | { type: 'resolve'; ids: string[]; resolution: NoteResolution }
  | { type: 'reopen'; ids: string[] }
  | { type: 'sent'; notes: SentNote[]; at: number; to?: string }

export const isOpenNote = (note: Pick<DiffComment, 'resolved'>): boolean => !note.resolved

/** Resolved notes are done with, and sent ones are with the agent already. */
export const isUnsentNote = (note: Pick<DiffComment, 'resolved' | 'sentAt'>): boolean =>
  !note.resolved && !note.sentAt
