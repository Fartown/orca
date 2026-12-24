import type { StateCreator } from 'zustand'
import type { AppState } from '@/store/types'
import {
  readOwnedDiffComments,
  type DiffCommentOwner
} from '@/store/slices/diff-comments/diff-comment-owner'
import {
  enqueueDiffCommentHostWrite,
  reconcileDiffCommentQueueFloor
} from '@/store/slices/diff-comments/diff-comment-persistence'
import { writeDiffCommentsToHost } from '@/store/slices/diff-comments/diff-comment-host-write'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import {
  markdownNoteAnchor,
  sameMarkdownRevision
} from '../../../../shared/markdown-review-anchor-recovery/markdown-note'

export type MarkdownTarget = Pick<
  DiffComment,
  'startLine' | 'lineNumber' | 'selectedText' | 'markdownAnchor'
>

export async function moveMarkdownNote(
  set: Parameters<StateCreator<AppState>>[0],
  get: () => AppState,
  owner: DiffCommentOwner,
  before: DiffComment,
  target: MarkdownTarget
): Promise<boolean> {
  if (
    before.source !== 'markdown' ||
    before.worktreeId !== owner.worktreeId ||
    !target.selectedText?.trim() ||
    !target.markdownAnchor?.digest
  ) {
    return false
  }
  const original = markdownNoteAnchor(before)?.original ?? {
    startLine: before.startLine ?? before.lineNumber,
    endLine: before.lineNumber,
    quote: before.selectedText
  }
  const next: DiffComment = {
    ...before,
    lineNumber: target.lineNumber,
    startLine: target.startLine,
    selectedText: target.selectedText.trim(),
    markdownAnchor: { ...target.markdownAnchor, original },
    updatedAt: Math.max(Date.now(), (before.updatedAt ?? before.createdAt) + 1),
    sentAt: undefined
  }
  let success = false
  await enqueueDiffCommentHostWrite(owner, async () => {
    const notes = readOwnedDiffComments(get(), owner)
    if (!notes?.some((n) => sameMarkdownRevision(n, before))) {
      return
    }
    const saved = await writeDiffCommentsToHost(owner, {
      diffCommentsBase: notes,
      diffComments: notes.map((n) => (n.id === before.id ? next : n))
    })
    const result = saved?.find((n) => n.id === before.id)
    if (!result || !sameMarkdownRevision(result, next)) {
      return
    }
    reconcileDiffCommentQueueFloor(set, owner, (current) => {
      if (!current.some((n) => sameMarkdownRevision(n, before))) {
        return null
      }
      return current.map((n) => (n.id === before.id ? result : n))
    })
    success = true
  })
  return success
}
