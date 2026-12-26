import type { StateCreator } from 'zustand'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { noteHostWriter } from '@/components/markdown-review-anchor-recovery/positioned-note-write'
import { writeDiffCommentsToHost } from '@/store/slices/diff-comments/diff-comment-host-write'
import {
  diffCommentOwnerKey,
  readOwnedDiffComments,
  type DiffCommentOwner
} from '@/store/slices/diff-comments/diff-comment-owner'
import {
  enqueueDiffCommentHostWrite,
  reconcileDiffCommentQueueFloor
} from '@/store/slices/diff-comments/diff-comment-persistence'
import type { AppState } from '@/store/types'
import { matchesDeliveredDiffComment } from '../../../../../shared/file-review/diff-comment-mutation'
import type { DiffComment } from '../../../../../shared/file-review/diff-comment-types'
import type { NoteThreadChange } from '../../../../../shared/markdown-reader/note-thread'
import {
  applyNoteThreadChanges,
  keepNoteThread,
  showsNoteThreadChange
} from '../../../../../shared/markdown-reader/note-thread-changes'
import { REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import { undoNoteThreadChange } from './undo-note-thread-change'

export type NoteThreadWriteResult = 'saved' | 'unsupported' | 'failed'

// Steps shown but not yet answered by the host, so one answer does not hide the steps behind it.
const waitingByOwner = new Map<string, NoteThreadChange[]>()

function setWaiting(key: string, waiting: NoteThreadChange[]): void {
  if (waiting.length > 0) {
    waitingByOwner.set(key, waiting)
  } else {
    waitingByOwner.delete(key)
  }
}

function changedNoteIds(change: NoteThreadChange): Set<string> {
  return new Set(
    'id' in change
      ? [change.id]
      : change.type === 'sent'
        ? change.notes.map((note) => note.id)
        : change.ids
  )
}

function unlessSame(before: DiffComment[], after: DiffComment[]): DiffComment[] | null {
  return after.some((note, index) => note !== before[index]) ? after : null
}

/** Shows one step on the notes at once, saves it on their host, and takes it back if that fails. Never retried. */
export async function writeNoteThreadChange(
  set: Parameters<StateCreator<AppState>>[0],
  get: () => AppState,
  owner: DiffCommentOwner,
  change: NoteThreadChange
): Promise<NoteThreadWriteResult> {
  const shown = readOwnedDiffComments(get(), owner)
  if (!shown) {
    return 'failed'
  }
  if (!unlessSame(shown, applyNoteThreadChanges(shown, [change]))) {
    return showsNoteThreadChange(shown, change) ? 'saved' : 'failed'
  }
  const ids = changedNoteIds(change)
  const before = new Map(shown.filter((note) => ids.has(note.id)).map((note) => [note.id, note]))
  const key = diffCommentOwnerKey(owner)
  setWaiting(key, [...(waitingByOwner.get(key) ?? []), change])
  const update = (next: (note: DiffComment) => DiffComment): void =>
    reconcileDiffCommentQueueFloor(set, owner, (notes) =>
      unlessSame(
        notes,
        notes.map((note) => (ids.has(note.id) ? next(note) : note))
      )
    )
  update((note) => applyNoteThreadChanges([note], [change])[0])

  let result: NoteThreadWriteResult = 'failed'
  await enqueueDiffCommentHostWrite(owner, async () => {
    let saved: DiffComment[] | undefined
    try {
      const writer = await noteHostWriter(get(), owner, REVIEW_NOTE_THREADS_RUNTIME_CAPABILITY)
      if (writer === 'unsupported') {
        result = 'unsupported'
      } else if (writer && readOwnedDiffComments(get(), owner)) {
        saved = await writeDiffCommentsToHost(owner, { noteThreadChanges: [change] }, writer)
      }
    } catch (error) {
      console.error('Failed to save a change to review notes:', error)
    }
    const waiting = (waitingByOwner.get(key) ?? []).filter((one) => one !== change)
    setWaiting(key, waiting)
    if (!saved) {
      update((note) => {
        const was = before.get(note.id)
        return was ? undoNoteThreadChange(note, was, change) : note
      })
      return
    }
    result = showsNoteThreadChange(saved, change) ? 'saved' : 'failed'
    const held = new Map(saved.map((note) => [note.id, note]))
    update((note) => {
      const actual = held.get(note.id)
      if (!actual) {
        return note
      }
      // A note whose text is still being saved keeps that text and takes only the thread.
      const settled = matchesDeliveredDiffComment(note, actual)
        ? actual
        : keepNoteThread(actual, note)
      return applyNoteThreadChanges([settled], waiting)[0]
    })
  })
  return result
}

export function reportNoteThreadFailure(result: Exclude<NoteThreadWriteResult, 'saved'>): false {
  toast.error(
    result === 'unsupported'
      ? translate(
          'markdownReader.noteThreads.hostUpdate',
          'Update Orca on the workspace host to reply to comments or resolve them.'
        )
      : translate(
          'markdownReader.noteThreads.saveFailed',
          "Couldn't save the change to this comment."
        )
  )
  return false
}
