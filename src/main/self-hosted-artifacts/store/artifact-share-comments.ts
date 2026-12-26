import { createHash, randomBytes } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { relativePathInsideRoot } from '../artifact-share-owner-paths'
import { moveMarkdownPosition } from '../../../shared/self-hosted-artifacts/markdown-anchor'
import { moveHtmlPosition } from '../../../shared/self-hosted-artifacts/html-anchor'
import {
  ARTIFACT_SHARE_COMMENT_LIMITS,
  type ArtifactShareComment,
  type ArtifactShareCommentInput,
  type ArtifactShareThreadChange
} from '../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { changeSharedThread, withSharedThread, type SharedThread } from '../artifact-share-thread'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import { ARTIFACT_SHARE_FILE_VERSION } from './artifact-share-json-file'
import {
  commentFileVersion,
  compactAnchorContext,
  writeCommentData,
  commentFilePath,
  readComments,
  toFile,
  type ArtifactShareCommentTarget,
  type StoredArtifactShareCommentFile,
  type StoredCommentFileShape
} from './artifact-share-comment-file'
import { artifactShareCommentsDir } from './artifact-share-store-layout'

export type {
  ArtifactShareCommentTarget,
  StoredArtifactShareCommentFile
} from './artifact-share-comment-file'

const RECEIPT_WINDOW = 24 * 60 * 60 * 1000
export class ArtifactShareCommentsFullError extends Error {}
export class ArtifactShareConflict extends Error {}

/** Every write goes through one cross-process lock, like the share records. */
function mutateCommentFile<T>(
  home: string,
  target: ArtifactShareCommentTarget,
  apply: (file: StoredCommentFileShape) => T
): Promise<T> {
  const path = commentFilePath(home, target)
  return withFileTransactionLock(path, async () => {
    const file = (await readComments(path)) ?? {
      version: ARTIFACT_SHARE_FILE_VERSION,
      rootPath: target.rootPath,
      relativePath: target.relativePath,
      comments: []
    }
    const result = apply(file)
    await writeCommentData(path, {
      ...file,
      version: commentFileVersion(file),
      // Why bounded: tombstones only need to outlive the next import, not grow forever.
      deletedIds: (file.deletedIds ?? []).slice(-ARTIFACT_SHARE_COMMENT_LIMITS.perFile)
    })
    return result
  })
}

export async function readArtifactShareComments(
  home: string,
  target: ArtifactShareCommentTarget
): Promise<ArtifactShareComment[]> {
  const stored = await readComments(commentFilePath(home, target))
  return stored ? stored.comments : []
}

export function addArtifactShareComment(
  home: string,
  target: ArtifactShareCommentTarget,
  input: ArtifactShareCommentInput,
  now: Date,
  operation?: string
): Promise<ArtifactShareComment> {
  return mutateCommentFile(home, target, (file) => {
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.body,
          input.quote,
          input.anchorContext,
          input.author,
          ...(input.anchorContext?.html ? [] : [input.startLine, input.endLine])
        ])
      )
      .digest('hex')
    if (operation) {
      const cutoff = now.getTime() - RECEIPT_WINDOW
      const time = Number(operation.split('-')[0])
      if (
        !/^\d{13}-[a-f0-9]{32}$/.test(operation) ||
        time < cutoff ||
        time > now.getTime() + 600_000
      ) {
        throw new ArtifactShareConflict()
      }
      file.receipts = (file.receipts ?? []).filter(
        (r) => Number(r.operation.split('-')[0]) >= cutoff
      )
      const previous = file.receipts.find((r) => r.operation === operation)
      if (previous) {
        const existing = file.comments.find((c) => c.id === previous.id)
        if (!existing || fingerprint !== previous.fingerprint) {
          throw new ArtifactShareConflict()
        }
        return existing
      }
      if (file.receipts.length >= 2048) {
        throw new ArtifactShareCommentsFullError()
      }
    }
    if (file.comments.length >= ARTIFACT_SHARE_COMMENT_LIMITS.perFile) {
      throw new ArtifactShareCommentsFullError(`${target.relativePath} has too many comments`)
    }
    const anchorContext = compactAnchorContext(input.anchorContext)
    const comment: ArtifactShareComment = {
      id: randomBytes(12).toString('base64url'),
      ...(input.author ? { author: input.author } : {}),
      body: input.body,
      startLine: input.startLine,
      endLine: input.endLine,
      ...(input.quote ? { quote: input.quote } : {}),
      ...(anchorContext ? { anchorContext } : {}),
      createdAt: now.toISOString()
    }
    file.comments.push(comment)
    if (operation) {
      file.receipts?.push({ operation, fingerprint, id: comment.id })
    }
    return comment
  })
}

/** Any reader with the link may change any comment; a share link carries no identity. */
export function editArtifactShareComment(
  home: string,
  target: ArtifactShareCommentTarget,
  change: {
    id: string
    body: string
    now: Date
    version?: string
    position?: Pick<ArtifactShareComment, 'quote' | 'anchorContext' | 'startLine' | 'endLine'>
  }
): Promise<ArtifactShareComment | null> {
  return mutateCommentFile(home, target, (file) => {
    const index = file.comments.findIndex((comment) => comment.id === change.id)
    const stored = file.comments[index]
    if (!stored) {
      return null
    }
    const version = stored.updatedAt ?? stored.createdAt
    if (change.version !== undefined && change.version !== version) {
      throw new ArtifactShareConflict()
    }
    const updatedAt = new Date(
      Math.max(change.now.getTime(), (Date.parse(version) || 0) + 1)
    ).toISOString()
    const updated = {
      ...stored,
      ...(change.position &&
        (change.position.anchorContext?.html
          ? moveHtmlPosition(stored, change.position)
          : moveMarkdownPosition(stored, change.position))),
      body: change.body,
      updatedAt
    }
    file.comments[index] = updated
    return updated
  })
}

/** Applied to what is stored, whatever version the reader saw: an answer never overwrites another. */
export function changeArtifactShareThread(
  home: string,
  target: ArtifactShareCommentTarget,
  { ids, change, now }: { ids: readonly string[]; change: ArtifactShareThreadChange; now: Date }
): Promise<ArtifactShareComment[]> {
  return mutateCommentFile(home, target, (file) => {
    const changed = file.comments.flatMap((comment) => {
      const next = ids.includes(comment.id)
        ? changeSharedThread(comment, change, now.toISOString())
        : null
      return next ? [next] : []
    })
    file.comments = file.comments.map(
      (comment) => changed.find(({ id }) => id === comment.id) ?? comment
    )
    return changed
  })
}

/** Removes the listed comments, or all of them: a reader on the page, or the CLI on this computer. */
export function deleteArtifactShareComments(
  home: string,
  target: ArtifactShareCommentTarget,
  ids: ReadonlySet<string> | 'all',
  version?: string | ReadonlyMap<string, string>
): Promise<ArtifactShareComment[]> {
  return mutateCommentFile(home, target, (file) => {
    const removed = file.comments.filter((comment) => ids === 'all' || ids.has(comment.id))
    if (
      version !== undefined &&
      removed.some(
        (c) =>
          (c.updatedAt ?? c.createdAt) !==
          (typeof version === 'string' ? version : version.get(c.id))
      )
    ) {
      throw new ArtifactShareConflict(
        'The comment changed. Read the latest comments before deleting.'
      )
    }
    file.comments = file.comments.filter((comment) => !removed.includes(comment))
    file.deletedIds = [...(file.deletedIds ?? []), ...removed.map((comment) => comment.id)]
    return removed
  })
}

/** Every commented file on this computer; unreadable or newer-format files are skipped, not fatal. */
export async function listArtifactShareCommentFiles(
  home: string
): Promise<StoredArtifactShareCommentFile[]> {
  let names: string[]
  try {
    names = await readdir(artifactShareCommentsDir(home))
  } catch {
    return []
  }
  const files: StoredArtifactShareCommentFile[] = []
  for (const name of names) {
    if (!name.endsWith('.json')) {
      continue
    }
    try {
      const stored = await readComments(join(artifactShareCommentsDir(home), name))
      if (stored) {
        files.push(toFile(stored))
      }
    } catch {
      continue
    }
  }
  return files
}

/** Comment files for one file; a folder shared at different depths over time can hold several. */
export async function findArtifactShareCommentFiles(
  home: string,
  absolutePath: string
): Promise<StoredArtifactShareCommentFile[]> {
  // A damaged file must fail an explicit read or bulk deletion, never look like an empty list.
  const matches: StoredArtifactShareCommentFile[] = []
  for (let rootPath = dirname(absolutePath); ; rootPath = dirname(rootPath)) {
    const relativePath = relativePathInsideRoot(rootPath, absolutePath)
    if (relativePath) {
      const file = await readComments(commentFilePath(home, { rootPath, relativePath }))
      if (file) {
        if (file.rootPath !== rootPath || file.relativePath !== relativePath) {
          throw new Error('Comment file does not belong to the selected document.')
        }
        matches.push(toFile(file))
      }
    }
    if (rootPath === dirname(rootPath)) {
      return matches
    }
  }
}

/** Directory scans are hints. Keep public edits and deletes out until the workspace write resolves. */
export function withCurrentArtifactShareCommentFile(
  home: string,
  target: ArtifactShareCommentTarget,
  sync: (
    file: StoredArtifactShareCommentFile,
    saveThreads: (threads: ReadonlyMap<string, SharedThread>) => Promise<void>
  ) => Promise<number>
): Promise<number> {
  const path = commentFilePath(home, target)
  return withFileTransactionLock(path, async () => {
    const stored = await readComments(path)
    if (
      !stored ||
      stored.rootPath !== target.rootPath ||
      stored.relativePath !== target.relativePath
    ) {
      return 0
    }
    return sync(toFile(stored), async (threads) => {
      if (threads.size === 0) {
        return
      }
      const comments = stored.comments.map((comment) => {
        const thread = threads.get(comment.id)
        return thread ? withSharedThread(comment, thread) : comment
      })
      const file = { ...stored, comments }
      await writeCommentData(path, { ...file, version: commentFileVersion(file) })
    })
  })
}
