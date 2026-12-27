import type { NoteGroup } from '@/components/markdown-reader/notes/notes-in-order'
import type { ArtifactShareComment } from '../../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import type { ShareCommentPlacement } from '../share-comment-anchors'
import { readShareCommentBlockRange } from '../share-comment-blocks'
import { shareCommentStart, type ShareCommentPlacements } from '../ShareCommentPlacements'

export type ShareCommentGroups = Record<NoteGroup, ArtifactShareComment[]>

/** Why the text of a comment cannot be shown; none while it is only folded away. */
export function lostReason(
  placement: ShareCommentPlacement | undefined
): Exclude<Extract<ShareCommentPlacement, { kind: 'unresolved' }>['reason'], 'hidden'> | null {
  return placement?.kind === 'unresolved' && placement.reason !== 'hidden' ? placement.reason : null
}

export const shareCommentGroup = (
  { resolvedAt }: Pick<ArtifactShareComment, 'resolvedAt'>,
  placement: ShareCommentPlacement | undefined
): NoteGroup => (resolvedAt ? 'resolved' : lostReason(placement) ? 'outdated' : 'open')

const isBefore = (one: Node, other: Node): boolean =>
  (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

const startOffset = (placement: ShareCommentPlacement | undefined): number =>
  placement?.kind === 'text' ? (placement.ranges[0]?.startOffset ?? 0) : 0

/** In the order of the text; those whose text is gone are where the line they had is now. */
export function groupShareComments(
  comments: readonly ArtifactShareComment[],
  placements: ShareCommentPlacements
): ShareCommentGroups {
  const groups: ShareCommentGroups = { open: [], resolved: [], outdated: [] }
  const placed = comments.map((comment) => {
    const placement = placements.get(comment.id)
    const start = shareCommentStart(placement)
    const line =
      start && placement?.block
        ? readShareCommentBlockRange(placement.block).startLine
        : comment.startLine
    return { comment, placement, start, line }
  })
  placed.sort((a, b) => {
    if (a.start && b.start && a.start !== b.start) {
      return isBefore(a.start, b.start) ? -1 : 1
    }
    if (!a.start || !b.start) {
      return a.line - b.line || a.comment.createdAt.localeCompare(b.comment.createdAt)
    }
    return (
      startOffset(a.placement) - startOffset(b.placement) ||
      a.comment.startLine - b.comment.startLine ||
      a.comment.createdAt.localeCompare(b.comment.createdAt)
    )
  })
  for (const { comment, placement } of placed) {
    groups[shareCommentGroup(comment, placement)].push(comment)
  }
  return groups
}

/** How many comments are under each heading; `headings` are the elements in the order of the text. */
export function countByHeading(
  comments: readonly ArtifactShareComment[],
  placements: ShareCommentPlacements,
  headings: readonly HTMLElement[]
): Map<string, number> {
  const counts = new Map<string, number>()
  for (const { id } of comments) {
    const start = shareCommentStart(placements.get(id))
    if (!start) {
      continue
    }
    let low = 0
    let high = headings.length
    while (low < high) {
      const middle = (low + high) >> 1
      const heading = headings[middle]!
      if (heading.contains(start) || isBefore(heading, start)) {
        low = middle + 1
      } else {
        high = middle
      }
    }
    const heading = headings[low - 1]
    if (heading) {
      counts.set(heading.id, (counts.get(heading.id) ?? 0) + 1)
    }
  }
  return counts
}
