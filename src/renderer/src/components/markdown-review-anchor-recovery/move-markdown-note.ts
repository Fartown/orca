import type { StateCreator } from 'zustand'
import type { AppState } from '@/store/types'
import type { DiffCommentOwner } from '@/store/slices/diff-comments/diff-comment-owner'
import { writePositionedNotes } from './positioned-note-write'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { markdownNoteAnchor } from '../../../../shared/markdown-review-anchor-recovery/markdown-note'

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
  return Boolean(await writePositionedNotes(set, get, owner, [before], [next]))
}
