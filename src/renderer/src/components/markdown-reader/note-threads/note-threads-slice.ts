import type { StateCreator } from 'zustand'
import type { DiffCommentOwner } from '../../../store/slices/diff-comments/diff-comment-owner'
import type { AppState } from '../../../store/types'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { NoteThreadChange } from '../../../../../shared/markdown-reader/note-thread'
import { markNotesSent } from './mark-notes-sent'
import { reportNoteThreadFailure, writeNoteThreadChange } from './write-note-thread-change'

export type NoteThreadsSlice = {
  /** Replies to a note, or resolves or reopens notes, on their host; shown at once, taken back on failure. */
  changeNoteThread: (owner: DiffCommentOwner, change: NoteThreadChange) => Promise<boolean>
  /** `notes` as they were when sent; one edited or replied to since stays unsent. */
  markMarkdownNotesSent: (
    owner: DiffCommentOwner,
    notes: readonly DiffComment[],
    sentTo?: string
  ) => Promise<boolean>
}

export const createNoteThreadsSlice: StateCreator<AppState, [], [], NoteThreadsSlice> = (
  set,
  get
) => ({
  changeNoteThread: async (owner, change) => {
    const result = await writeNoteThreadChange(set, get, owner, change)
    return result === 'saved' || reportNoteThreadFailure(result)
  },
  markMarkdownNotesSent: (owner, notes, sentTo) => markNotesSent(set, get, owner, notes, sentTo)
})
