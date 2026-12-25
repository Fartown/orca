import {
  hasReviewPosition,
  sameMarkdownPosition
} from '../markdown-review-anchor-recovery/markdown-note'
import type { NoteThreadChange } from '../markdown-reader/note-thread'
import {
  applyNoteThreadChanges,
  hasNoteThread,
  keepNoteThread
} from '../markdown-reader/note-thread-changes'
import type { DiffComment } from './diff-comment-types'
import { canonicalJson } from '../self-hosted-artifacts/html-fingerprint'

export type DiffCommentDeliverySnapshot = Pick<
  DiffComment,
  | 'markdownAnchor'
  | 'body'
  | 'filePath'
  | 'id'
  | 'lineNumber'
  | 'selectedText'
  | 'source'
  | 'startLine'
  | 'updatedAt'
  | 'htmlAnchor'
  | 'htmlImport'
  | 'markdownImport'
>

/** Mutation-only snapshot; never persisted with workspace metadata. */
export type DiffCommentBaseMutation = {
  diffCommentsBase?: DiffComment[]
  deliveredDiffCommentSnapshots?: readonly DiffCommentDeliverySnapshot[]
  noteThreadChanges?: readonly NoteThreadChange[]
}

export function matchesDeliveredDiffComment(
  comment: DiffCommentDeliverySnapshot,
  snapshot: DiffCommentDeliverySnapshot
): boolean {
  return (
    sameMarkdownPosition(comment.markdownAnchor, snapshot.markdownAnchor) &&
    comment.id === snapshot.id &&
    comment.body === snapshot.body &&
    comment.filePath === snapshot.filePath &&
    comment.lineNumber === snapshot.lineNumber &&
    comment.startLine === snapshot.startLine &&
    comment.selectedText === snapshot.selectedText &&
    comment.source === snapshot.source &&
    (comment.markdownImport === snapshot.markdownImport ||
      canonicalJson(comment.markdownImport) === canonicalJson(snapshot.markdownImport)) &&
    comment.htmlImport?.version === snapshot.htmlImport?.version &&
    comment.htmlImport?.fingerprint === snapshot.htmlImport?.fingerprint &&
    (comment.htmlAnchor === snapshot.htmlAnchor ||
      canonicalJson(comment.htmlAnchor) === canonicalJson(snapshot.htmlAnchor)) &&
    comment.updatedAt === snapshot.updatedAt
  )
}

export function sameReviewNoteRevision(a: DiffComment, b: DiffComment): boolean {
  return (
    a.worktreeId === b.worktreeId &&
    a.createdAt === b.createdAt &&
    a.sentAt === b.sentAt &&
    a.htmlImport?.detached === b.htmlImport?.detached &&
    matchesDeliveredDiffComment(a, b)
  )
}

function indexRevisionsById(
  revisions: readonly DiffCommentDeliverySnapshot[]
): Map<string, DiffCommentDeliverySnapshot[]> {
  const byId = new Map<string, DiffCommentDeliverySnapshot[]>()
  for (const revision of revisions) {
    const bucket = byId.get(revision.id)
    if (bucket) {
      bucket.push(revision)
    } else {
      byId.set(revision.id, [revision])
    }
  }
  return byId
}

/** Same answer as `revisions.some(r => matchesDeliveredDiffComment(note, r))`, by id lookup so whole-list scans stay linear. */
export function createDeliveredDiffCommentMatcher(
  revisions: readonly DiffCommentDeliverySnapshot[]
): (note: DiffCommentDeliverySnapshot) => boolean {
  // Built on the first query: callers often pass it to an empty or short-circuiting scan.
  let byId: Map<string, DiffCommentDeliverySnapshot[]> | undefined
  return (note) => {
    byId ??= indexRevisionsById(revisions)
    return (
      byId.get(note.id)?.some((revision) => matchesDeliveredDiffComment(note, revision)) ?? false
    )
  }
}

/** Same answer as `revisions.filter(r => notes.some(n => matchesDeliveredDiffComment(n, r)))`, in one pass over notes. */
export function filterRevisionsStillListed<T extends DiffCommentDeliverySnapshot>(
  revisions: readonly T[],
  notes: readonly DiffCommentDeliverySnapshot[]
): T[] {
  if (revisions.length === 0) {
    return []
  }
  // Why: index the reported side and stop once all are found, so a one-note report doesn't index the whole list.
  const byId = indexRevisionsById(revisions)
  const listed = new Set<DiffCommentDeliverySnapshot>()
  const wanted = new Set(revisions).size
  for (const note of notes) {
    for (const revision of byId.get(note.id) ?? []) {
      if (!listed.has(revision) && matchesDeliveredDiffComment(note, revision)) {
        listed.add(revision)
      }
    }
    if (listed.size === wanted) {
      break
    }
  }
  return revisions.filter((revision) => listed.has(revision))
}

// Why: a writer's list can predate another device's edits, so apply only what it changed since its base.
export function mergeDiffCommentMutation(
  base: readonly DiffComment[],
  current: readonly DiffComment[],
  requested: readonly DiffComment[]
): DiffComment[] {
  const baseById = new Map(base.map((comment) => [comment.id, comment]))
  const requestedById = new Map(requested.map((comment) => [comment.id, comment]))
  const retained = current.flatMap((comment) => {
    const before = baseById.get(comment.id)
    if (!before) {
      return [comment]
    }
    const after = requestedById.get(comment.id)
    // A stale or partial writer gets the current revision back for reconciliation.
    if (
      (hasReviewPosition(comment) ||
        hasReviewPosition(before) ||
        (after && hasReviewPosition(after))) &&
      (!sameReviewNoteRevision(comment, before) ||
        (after &&
          ((comment.markdownAnchor && !after.markdownAnchor) ||
            (comment.htmlAnchor && !after.htmlAnchor) ||
            (comment.htmlImport && !after.htmlImport) ||
            (comment.markdownImport && !after.markdownImport))))
    ) {
      return [comment]
    }
    if (!after) {
      return []
    }
    const imported = comment.markdownImport
    if (
      imported &&
      imported.version === after.markdownImport?.version &&
      (imported.detached || !matchesDeliveredDiffComment(comment, after))
    ) {
      return [
        keepNoteThread(comment, { ...after, markdownImport: { ...imported, detached: true } })
      ]
    }
    // Restoring the old wording is still a private edit, even if its digest matches again.
    if (
      comment.htmlImport &&
      after.htmlImport &&
      comment.htmlImport.version === after.htmlImport.version &&
      (comment.htmlImport.detached || !matchesDeliveredDiffComment(comment, after))
    ) {
      return [
        keepNoteThread(comment, {
          ...after,
          htmlImport: { ...comment.htmlImport, detached: true }
        })
      ]
    }
    return [
      JSON.stringify(before) === JSON.stringify(after) ? comment : keepNoteThread(comment, after)
    ]
  })
  const currentIds = new Set(current.map((comment) => comment.id))
  const added = requested.filter(
    (comment) => !baseById.has(comment.id) && !currentIds.has(comment.id)
  )
  return [...retained, ...added]
}

/** The list a write leaves; with a base, only the writer's edit applies, so a stale writer keeps others' notes. */
export function applyDiffCommentWrite(
  current: readonly DiffComment[] | undefined,
  {
    diffComments,
    diffCommentsBase,
    deliveredDiffCommentSnapshots,
    noteThreadChanges
  }: { diffComments?: DiffComment[] } & DiffCommentBaseMutation
): DiffComment[] | undefined {
  let notes = diffComments
    ? diffCommentsBase
      ? mergeDiffCommentMutation(diffCommentsBase, current ?? [], diffComments)
      : preservePositionedNotes(current ?? [], diffComments)
    : undefined
  if (deliveredDiffCommentSnapshots) {
    const expected = new Map(deliveredDiffCommentSnapshots.map((note) => [note.id, note]))
    notes = (notes ?? current)?.filter((note) => {
      const snapshot = expected.get(note.id)
      // Only older clients remove a Markdown note they sent; one that was answered since is kept.
      return !snapshot || hasNoteThread(note) || !matchesDeliveredDiffComment(note, snapshot)
    })
  }
  if (noteThreadChanges) {
    notes = applyNoteThreadChanges(notes ?? current ?? [], noteThreadChanges)
  }
  return notes
}

/** A full list without a base cannot prove a positioned note was intentionally changed. */
function preservePositionedNotes(
  current: readonly DiffComment[],
  written: DiffComment[]
): DiffComment[] {
  const imported = (note: DiffComment): boolean =>
    Boolean(
      note.markdownImport ||
      note.htmlImport ||
      (note.htmlAnchor && note.id.startsWith('share-comment-'))
    )
  const heldById = new Map(current.map((note) => [note.id, note]))
  const requested = written.map((note) => {
    const held = heldById.get(note.id)
    return held ? keepNoteThread(held, note) : note
  })
  const requestedIds = new Set(requested.map((note) => note.id))
  const protectedNotes = current.filter(
    (note) => hasReviewPosition(note) || (hasNoteThread(note) && !requestedIds.has(note.id))
  )
  if (!protectedNotes.length && !requested.some(imported)) {
    return requested
  }
  const ids = new Set(protectedNotes.map((note) => note.id))
  return [...requested.filter((note) => !ids.has(note.id) && !imported(note)), ...protectedNotes]
}
