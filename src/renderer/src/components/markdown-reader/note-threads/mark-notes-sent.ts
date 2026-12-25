import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { noteHostWriter } from '@/components/markdown-review-anchor-recovery/positioned-note-write'
import {
  readOwnedDiffComments,
  type DiffCommentOwner
} from '@/store/slices/diff-comments/diff-comment-owner'
import type { AppState } from '@/store/types'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { SentNote } from '../../../../../shared/markdown-reader/note-thread'
import { isNoteAsSent } from '../../../../../shared/markdown-reader/note-thread-changes'
import { REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import { writeNoteThreadChange } from './write-note-thread-change'

function sentNote(note: DiffComment): SentNote {
  const { worktreeId: _worktreeId, createdAt: _createdAt, sentAt: _sentAt, ...sent } = note
  const { sentTo: _sentTo, resolved: _resolved, side: _side, ...content } = sent
  return content
}

/** Records that these notes, as they were when sent, reached an agent; what changed since stays unsent. */
export async function markNotesSent(
  set: Parameters<StateCreator<AppState>>[0],
  get: () => AppState,
  owner: DiffCommentOwner,
  notes: readonly DiffComment[],
  to?: string
): Promise<boolean> {
  if (notes.length === 0) {
    return true
  }
  const at = Date.now()
  const sent = notes.map(sentNote)
  const writer = await noteHostWriter(get(), owner, REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY)
  let saved: boolean
  if (writer === 'unsupported') {
    const sentById = new Map(sent.map((note) => [note.id, note]))
    const asSent = (readOwnedDiffComments(get(), owner) ?? []).filter((note) => {
      const snapshot = sentById.get(note.id)
      return !note.sentAt && snapshot && isNoteAsSent(note, snapshot)
    })
    saved = await get().markDiffCommentsSent(
      owner,
      asSent.map((note) => note.id),
      at
    )
  } else {
    const change = { type: 'sent' as const, notes: sent, at, ...(to && { to }) }
    saved = (await writeNoteThreadChange(set, get, owner, change)) === 'saved'
  }
  if (!saved) {
    toast.error(
      translate(
        'markdownReader.noteThreads.sentFailed',
        "The comments were sent, but Orca couldn't mark them as sent."
      )
    )
  }
  return saved
}
