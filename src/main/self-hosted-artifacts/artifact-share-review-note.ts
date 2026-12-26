import { createHash } from 'node:crypto'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import { SHARE_NOTE_ID_PREFIX } from '../../shared/markdown-reader/share-note'
import { canonicalJson } from '../../shared/self-hosted-artifacts/html-fingerprint'
import type { ArtifactShareComment } from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import type { ArtifactShareCommentImportRecord } from './store/artifact-share-comment-import-ledger'

export function artifactShareReviewNoteId(commentId: string): string {
  return `${SHARE_NOTE_ID_PREFIX}${commentId}`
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
  if (/\.html?$/i.test(filePath)) {
    return importedHtmlNote(note, comment)
  }
  const { markdown, prefix, suffix, heading } = comment.anchorContext ?? {}
  const version = commentVersion(comment)
  const anchor = markdown ? { ...markdown, prefix, suffix, heading } : undefined
  const imported = { ...note, ...(comment.updatedAt ? { updatedAt: Date.parse(version) } : {}) }
  return {
    ...imported,
    markdownImport: { version, anchor, fingerprint: fingerprint(imported, version, anchor) }
  }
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

// Sending, answering or resolving a note does not change what the reader wrote or where they put it.
function fingerprint(note: DiffComment, version: string, anchor?: unknown): string {
  const {
    sentAt: _sentAt,
    sentTo: _sentTo,
    replies: _replies,
    resolved: _resolved,
    htmlImport: _import,
    markdownImport: _markdown,
    ...content
  } = note
  return createHash('sha256').update(canonicalJson({ version, content, anchor })).digest('hex')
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

export function untouchedReviewNote(note: DiffComment): boolean {
  const baseline = note.markdownImport ?? note.htmlImport
  return (
    !!baseline &&
    !baseline.detached &&
    (!!note.markdownImport || !!note.htmlAnchor) &&
    fingerprint(note, baseline.version, note.markdownImport?.anchor) === baseline.fingerprint
  )
}
