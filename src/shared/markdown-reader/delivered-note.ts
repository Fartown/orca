import type { DiffCommentDeliverySnapshot } from '../file-review/diff-comment-mutation'
import { sameMarkdownPosition } from '../markdown-review-anchor-recovery/markdown-note'
import { canonicalJson } from '../self-hosted-artifacts/html-fingerprint'

/** Whether a note is still what was sent. Apart from the writes that use it, which the note threads are part of. */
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
