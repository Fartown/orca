import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import { SHARE_NOTE_ID_PREFIX } from '../../shared/markdown-reader/share-note'
import { mergeWorkspaceReviewNotes as mergeReviewNotes } from '../../shared/self-hosted-artifacts/cleared-share-notes'

type Listener = (noteIds: readonly string[]) => void
const listeners = new Set<Listener>()

/** Hears which readers' comments were answered, resolved or reopened in a workspace of this computer. */
export function onSharedThreadsChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const threadOf = (note: DiffComment | undefined): string =>
  JSON.stringify([note?.replies ?? [], Boolean(note?.resolved)])

/** Every write of a workspace's notes comes through here, whichever client or agent made it. */
export const mergeWorkspaceReviewNotes: typeof mergeReviewNotes = (current, updates) => {
  const merged = mergeReviewNotes(current, updates)
  if (listeners.size > 0) {
    const before = new Map(current?.diffComments?.map((note) => [note.id, note]))
    const changed = (merged.diffComments ?? [])
      .filter(
        (note) =>
          note.id.startsWith(SHARE_NOTE_ID_PREFIX) &&
          before.get(note.id) !== note &&
          threadOf(before.get(note.id)) !== threadOf(note)
      )
      .map(({ id }) => id)
    if (changed.length > 0) {
      listeners.forEach((listener) => listener(changed))
    }
  }
  return merged
}
