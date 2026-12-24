import { createHash } from 'node:crypto'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import { canonicalJson } from '../../shared/self-hosted-artifacts/html-fingerprint'
import type { ArtifactShareComment } from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import type { ArtifactShareCommentImportRecord } from './store/artifact-share-comment-import-ledger'

export function artifactShareReviewNoteId(commentId: string): string {
  return `share-comment-${commentId}`
}

export function toReviewNote(
  worktreeId: string,
  filePath: string,
  comment: ArtifactShareComment
): DiffComment {
  const createdAt = Date.parse(comment.createdAt)
  const note: DiffComment = {
    id: artifactShareReviewNoteId(comment.id),
    worktreeId,
    filePath,
    source: 'markdown',
    ...(comment.startLine === comment.endLine ? {} : { startLine: comment.startLine }),
    lineNumber: comment.endLine,
    ...(comment.quote ? { selectedText: comment.quote } : {}),
    // Why the name in the body: notes have no author field, and the agent should know who asked.
    body: comment.author
      ? `${comment.author} via share link: ${comment.body}`
      : `Via share link: ${comment.body}`,
    createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
    side: 'modified'
  }
  return /\.html?$/i.test(filePath) ? importedHtmlNote(note, comment) : note
}

export function commentVersion(comment: ArtifactShareComment): string {
  return comment.updatedAt ?? comment.createdAt
}

export function needsSync(
  comment: ArtifactShareComment,
  ledger: ReadonlyMap<string, ArtifactShareCommentImportRecord>
): boolean {
  const record = ledger.get(comment.id)
  if (!record) {
    return true
  }
  if (record.fingerprint) {
    return Date.parse(record.version) < Date.parse(commentVersion(comment))
  }
  return record.noteBody !== null && record.version !== commentVersion(comment)
}

// A delivery flag may change without changing what the reader wrote or where they put it.
function fingerprint(note: DiffComment, version: string): string {
  const { sentAt: _sentAt, htmlImport: _import, ...content } = note
  return createHash('sha256').update(canonicalJson({ version, content })).digest('hex')
}

function importedHtmlNote(note: DiffComment, comment: ArtifactShareComment): DiffComment {
  const { html, prefix, suffix, offset } = comment.anchorContext ?? {}
  const version = commentVersion(comment)
  const imported = {
    ...note,
    htmlAnchor: { html, prefix, suffix, offset },
    ...(comment.updatedAt ? { updatedAt: Date.parse(comment.updatedAt) } : {})
  }
  return { ...imported, htmlImport: { version, fingerprint: fingerprint(imported, version) } }
}

export function untouchedHtmlNote(note: DiffComment): boolean {
  const baseline = note.htmlImport
  return (
    !!baseline &&
    !baseline.detached &&
    !!note.htmlAnchor &&
    fingerprint(note, baseline.version) === baseline.fingerprint
  )
}
