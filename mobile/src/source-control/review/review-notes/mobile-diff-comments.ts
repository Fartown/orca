import type {
  DiffComment,
  DiffReviewScope
} from '../../../../../src/shared/file-review/diff-comment-types'
import { DiffCommentSchema } from '../../../../../src/shared/file-review/diff-comment-schema'
import { isUnsentNote } from '../../../../../src/shared/markdown-reader/note-thread'
import { matchesDeliveredDiffComment } from '../../../../../src/shared/file-review/diff-comment-mutation'
import {
  mobileDiffReviewCommentMatchesItem,
  type MobileDiffReviewQueueItem
} from '../diff-state/mobile-diff-review-queue'

export type CreateMobileDiffCommentInput = {
  worktreeId: string
  filePath: string
  oldPath?: string
  /** Inclusive range start, below lineNumber; absent for a single line. */
  startLine?: number
  lineNumber: number
  body: string
  id: string
  createdAt: number
  scope?: DiffReviewScope
  diffIdentity?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function normalizeScope(value: unknown): DiffReviewScope | undefined {
  return value === 'unstaged' || value === 'staged' || value === 'branch' ? value : undefined
}

export function normalizeMobileDiffComments(value: unknown, worktreeId: string): DiffComment[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.flatMap((candidate): DiffComment[] => {
    if (!isRecord(candidate)) {
      return []
    }
    const id = typeof candidate.id === 'string' ? candidate.id : ''
    const filePath = typeof candidate.filePath === 'string' ? candidate.filePath : ''
    const lineNumber = typeof candidate.lineNumber === 'number' ? candidate.lineNumber : Number.NaN
    const body = typeof candidate.body === 'string' ? candidate.body.trim() : ''
    const createdAt = typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now()
    if (!id || !filePath || !body) {
      return []
    }
    return hostAcceptedNote({
      id,
      worktreeId: typeof candidate.worktreeId === 'string' ? candidate.worktreeId : worktreeId,
      filePath,
      source: candidate.source === 'markdown' ? 'markdown' : 'diff',
      htmlAnchor: candidate.htmlAnchor,
      htmlImport: candidate.htmlImport,
      markdownImport: candidate.markdownImport,
      markdownAnchor: candidate.markdownAnchor,
      selectedText: typeof candidate.selectedText === 'string' ? candidate.selectedText : undefined,
      startLine: typeof candidate.startLine === 'number' ? candidate.startLine : undefined,
      lineNumber,
      body,
      createdAt,
      updatedAt: typeof candidate.updatedAt === 'number' ? candidate.updatedAt : undefined,
      sentAt: typeof candidate.sentAt === 'number' ? candidate.sentAt : undefined,
      replies: candidate.replies,
      resolved: candidate.resolved,
      sentTo: candidate.sentTo,
      scope: normalizeScope(candidate.scope),
      oldPath: typeof candidate.oldPath === 'string' ? candidate.oldPath : undefined,
      diffIdentity: typeof candidate.diffIdentity === 'string' ? candidate.diffIdentity : undefined,
      side: 'modified'
    })
  })
}

// Why: the host refuses a note list holding any note its schema rejects, so keep only notes it accepts.
function hostAcceptedNote(comment: unknown): DiffComment[] {
  const parsed = DiffCommentSchema.safeParse(comment)
  return parsed.success ? [parsed.data] : []
}

export function createMobileDiffComment(input: CreateMobileDiffCommentInput): DiffComment | null {
  const body = input.body.trim()
  if (!body) {
    return null
  }
  const [comment] = hostAcceptedNote({
    id: input.id,
    worktreeId: input.worktreeId,
    filePath: input.filePath,
    oldPath: input.oldPath,
    source: 'diff',
    ...(input.startLine !== undefined && input.startLine < input.lineNumber
      ? { startLine: input.startLine }
      : {}),
    lineNumber: input.lineNumber,
    body,
    createdAt: input.createdAt,
    scope: input.scope,
    diffIdentity: input.diffIdentity,
    side: 'modified'
  })
  return comment ?? null
}

export function addMobileDiffComment(
  comments: readonly DiffComment[],
  input: CreateMobileDiffCommentInput
): { comments: DiffComment[]; comment: DiffComment | null } {
  const comment = createMobileDiffComment(input)
  if (!comment) {
    return { comments: [...comments], comment: null }
  }
  return { comments: [...comments, comment], comment }
}

/** Whether a note this save added is missing from the list the host answered with. */
export function droppedAddedMobileDiffComment(
  base: readonly DiffComment[],
  sent: readonly DiffComment[],
  saved: readonly DiffComment[]
): boolean {
  const known = new Set([...base, ...saved].map((comment) => comment.id))
  return sent.some((comment) => !known.has(comment.id))
}

export function removeMobileDiffComments(
  comments: readonly DiffComment[],
  ids: ReadonlySet<string>
): DiffComment[] {
  if (ids.size === 0) {
    return [...comments]
  }
  return comments.filter((comment) => !ids.has(comment.id))
}

export function removeDeliveredMobileDiffComments(
  comments: readonly DiffComment[],
  delivered: readonly DiffComment[]
): DiffComment[] {
  if (delivered.length === 0) {
    return [...comments]
  }
  const deliveredById = new Map(delivered.map((comment) => [comment.id, comment]))
  const sentAt = Date.now()
  return comments.flatMap((comment) => {
    const snapshot = deliveredById.get(comment.id)
    if (!snapshot || !matchesDeliveredDiffComment(comment, snapshot)) {
      return [comment]
    }
    // A document keeps its comments, with their replies, once they are sent.
    return comment.source === 'markdown' ? [{ ...comment, sentAt }] : []
  })
}

export function sendableMobileDiffComments(
  comments: readonly DiffComment[],
  sendingIds: ReadonlySet<string>
): DiffComment[] {
  return comments.filter((comment) => isUnsentNote(comment) && !sendingIds.has(comment.id))
}

/** The open file's notes by line, and which were written against an older version of its diff. */
export function mobileDiffReviewNotesForItem(
  comments: readonly DiffComment[],
  item: MobileDiffReviewQueueItem | null
): { commentsByLine: Map<number, DiffComment[]>; staleCommentIds: Set<string> } {
  const commentsByLine = new Map<number, DiffComment[]>()
  const staleCommentIds = new Set<string>()
  if (!item) {
    return { commentsByLine, staleCommentIds }
  }
  for (const comment of comments) {
    if (!mobileDiffReviewCommentMatchesItem(comment, item)) {
      continue
    }
    commentsByLine.set(comment.lineNumber, [
      ...(commentsByLine.get(comment.lineNumber) ?? []),
      comment
    ])
    if (comment.diffIdentity !== undefined && comment.diffIdentity !== item.diffIdentity) {
      staleCommentIds.add(comment.id)
    }
  }
  return { commentsByLine, staleCommentIds }
}
