import { createHash } from 'node:crypto'
import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import type { NoteReply, NoteThreadChange } from '../../shared/markdown-reader/note-thread'
import {
  ARTIFACT_SHARE_COMMENT_LIMITS,
  type ArtifactShareComment,
  type ArtifactShareReply,
  type ArtifactShareThreadChange
} from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import type { ArtifactShareCommentImportRecord } from './store/artifact-share-comment-import-ledger'

export type SharedThread = Pick<ArtifactShareComment, 'replies' | 'resolvedAt'>
type SyncedThread = NonNullable<ArtifactShareCommentImportRecord['thread']>

export function withSharedThread(
  comment: ArtifactShareComment,
  { replies, resolvedAt }: SharedThread
): ArtifactShareComment {
  const { replies: _replies, resolvedAt: _resolvedAt, ...rest } = comment
  return { ...rest, ...(replies?.length && { replies }), ...(resolvedAt && { resolvedAt }) }
}

/** What a reader does to an answer or the state; null when there is nothing of theirs to change. */
export function changeSharedThread(
  comment: ArtifactShareComment,
  change: ArtifactShareThreadChange,
  now: string
): ArtifactShareComment | null {
  const { replies = [], resolvedAt } = comment
  switch (change.type) {
    case 'reply': {
      if (replies.some(({ id }) => id === change.replyId)) {
        return comment
      }
      if (replies.length >= ARTIFACT_SHARE_COMMENT_LIMITS.repliesPerComment) {
        return null
      }
      const reply: ArtifactShareReply = {
        id: change.replyId,
        body: change.body,
        createdAt: now,
        fromReader: true
      }
      return withSharedThread(comment, {
        replies: [...replies, reply],
        resolvedAt
      })
    }
    case 'edit-reply':
    case 'remove-reply': {
      if (!replies.some(({ id, fromReader }) => id === change.replyId && fromReader)) {
        return null
      }
      const next = replies.flatMap((reply) => {
        if (reply.id !== change.replyId) {
          return [reply]
        }
        return change.type === 'edit-reply' ? [{ ...reply, body: change.body, updatedAt: now }] : []
      })
      return withSharedThread(comment, { replies: next, resolvedAt })
    }
    case 'resolve':
      return withSharedThread(comment, { replies, resolvedAt: resolvedAt ?? now })
    case 'reopen':
      return withSharedThread(comment, { replies })
  }
}

const NEVER_SYNCED: SyncedThread = { page: threadKey({}), resolved: false, readerReplies: [] }

function threadKey({ replies = [], resolvedAt }: SharedThread): string {
  return replies.length === 0 && !resolvedAt
    ? ''
    : createHash('sha256')
        .update(JSON.stringify([replies.map(({ id, body }) => [id, body]), Boolean(resolvedAt)]))
        .digest('hex')
}

export function isThreadSynced(
  comment: ArtifactShareComment,
  record: ArtifactShareCommentImportRecord | undefined
): boolean {
  return threadKey(comment) === (record?.thread ?? NEVER_SYNCED).page
}

/** For a comment whose note the user removed: nothing here to bring together. */
export function threadOnPage(comment: ArtifactShareComment): SyncedThread {
  return {
    page: threadKey(comment),
    resolved: Boolean(comment.resolvedAt),
    readerReplies: (comment.replies ?? []).flatMap(({ id, fromReader }) => (fromReader ? [id] : []))
  }
}

const iso = (time: number): string => new Date(time).toISOString()

/** Names stay in Orca: the link says nothing about who anyone is. */
const toShared = ({ id, body, createdAt, updatedAt }: NoteReply): ArtifactShareReply => ({
  id,
  body,
  createdAt: iso(createdAt),
  ...(updatedAt && { updatedAt: iso(updatedAt) })
})

const toNote = ({ id, body, createdAt, updatedAt }: ArtifactShareReply): NoteReply => ({
  id,
  body,
  fromReader: true,
  createdAt: Date.parse(createdAt),
  ...(updatedAt && { updatedAt: Date.parse(updatedAt) })
})

/**
 * Brings the two copies of a thread together. Readers own their answers and Orca owns the others,
 * except that either side may remove a reader's; for the state, the side that moved it wins.
 */
export function syncThread(
  comment: ArtifactShareComment,
  note: DiffComment,
  record: ArtifactShareCommentImportRecord | undefined
): { noteChanges: NoteThreadChange[]; shared: SharedThread | null; synced: SyncedThread } {
  const last = record?.thread ?? NEVER_SYNCED
  const known = new Set(last.readerReplies)
  const noteReplies = note.replies ?? []
  const fromReaders = (comment.replies ?? []).filter(({ fromReader }) => fromReader)
  const noteChanges: NoteThreadChange[] = []
  const kept = fromReaders.filter((reply) => {
    const held = noteReplies.find(({ id }) => id === reply.id)
    if (!held && known.has(reply.id)) {
      return false
    }
    if (!held) {
      noteChanges.push({ type: 'reply', id: note.id, reply: toNote(reply) })
    } else if (held.body !== reply.body) {
      const at = Date.parse(reply.updatedAt ?? reply.createdAt)
      const { id: replyId, body } = reply
      noteChanges.push({ type: 'edit-reply', id: note.id, replyId, body, at })
    }
    return true
  })
  const onPage = new Set(fromReaders.map(({ id }) => id))
  for (const { id, fromReader } of noteReplies) {
    if (fromReader && known.has(id) && !onPage.has(id)) {
      noteChanges.push({ type: 'remove-reply', id: note.id, replyId: id })
    }
  }
  const replies = [
    ...kept,
    ...noteReplies.filter(({ fromReader }) => !fromReader).map(toShared)
  ].toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))

  let { resolvedAt } = comment
  if (Boolean(resolvedAt) !== Boolean(note.resolved)) {
    if (Boolean(resolvedAt) === last.resolved) {
      resolvedAt = note.resolved && iso(note.resolved.at)
    } else if (resolvedAt) {
      const resolution = { at: Date.parse(resolvedAt), fromReader: true } as const
      noteChanges.push({ type: 'resolve', ids: [note.id], resolution })
    } else {
      noteChanges.push({ type: 'reopen', ids: [note.id] })
    }
  }
  const shared = { replies, resolvedAt }
  const page = threadKey(shared)
  return {
    noteChanges,
    shared: page === threadKey(comment) ? null : shared,
    synced: { page, resolved: Boolean(resolvedAt), readerReplies: kept.map(({ id }) => id) }
  }
}
