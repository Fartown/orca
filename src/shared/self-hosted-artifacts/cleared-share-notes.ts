import {
  applyDiffCommentWrite,
  type DiffCommentBaseMutation
} from '../file-review/diff-comment-mutation'
import type { DiffComment } from '../file-review/diff-comment-types'

type ReviewNotes = { diffComments?: DiffComment[]; clearedShareNoteIds?: string[] }

function isShareNoteId(id: unknown): id is string {
  return typeof id === 'string' && /^share-comment-[A-Za-z0-9_-]{16}$/.test(id)
}

export function restoreClearedShareNotes(raw: unknown): Pick<ReviewNotes, 'clearedShareNoteIds'> {
  const ids = Array.isArray(raw) ? raw.filter(isShareNoteId) : []
  return ids.length ? { clearedShareNoteIds: [...new Set(ids)] } : {}
}

export function mergeWorkspaceReviewNotes(
  current: ReviewNotes | undefined,
  updates: Pick<ReviewNotes, 'diffComments'> & DiffCommentBaseMutation
): ReviewNotes {
  const diffComments = applyDiffCommentWrite(current?.diffComments, updates)
  if (!diffComments) {
    return { diffComments }
  }

  // A delivery can clear an import before its separate ledger has been flushed.
  const retained = new Set(diffComments.map((note) => note.id))
  const removed =
    current?.diffComments?.filter((note) => isShareNoteId(note.id) && !retained.has(note.id)) ?? []
  if (!removed.length && !current?.clearedShareNoteIds?.length) {
    return { diffComments }
  }

  const cleared = new Set(
    restoreClearedShareNotes(current?.clearedShareNoteIds).clearedShareNoteIds
  )
  for (const note of removed) {
    cleared.add(note.id)
  }
  return {
    diffComments: diffComments.filter((note) => !cleared.has(note.id)),
    clearedShareNoteIds: [...cleared]
  }
}
