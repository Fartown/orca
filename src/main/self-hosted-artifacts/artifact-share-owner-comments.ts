import { realpath } from 'node:fs/promises'
import { extname } from 'node:path'
import type {
  ArtifactShareComment,
  ArtifactShareOwnerDeleteCommentsRequest
} from '../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import {
  ARTIFACT_SHARE_ERROR_CODES,
  ArtifactShareError
} from '../../shared/self-hosted-artifacts/artifact-share-errors'
import {
  deleteArtifactShareComments,
  findArtifactShareCommentFiles
} from './store/artifact-share-comments'
import { verifyHtmlSourceFile, verifyMarkdownSourceFile } from './html-source-verification'

export type ArtifactShareReviewNoteRemover = (
  absolutePath: string,
  commentIds: readonly string[]
) => Promise<number>

/** Comments are keyed by the canonical path the share server resolved, so look them up the same way. */
async function canonicalSourcePath(sourcePath: string): Promise<string> {
  try {
    return await realpath(sourcePath)
  } catch {
    throw new ArtifactShareError(
      ARTIFACT_SHARE_ERROR_CODES.pathDenied,
      'The file no longer exists on this computer.'
    )
  }
}

export async function listArtifactShareFileComments(
  home: string,
  sourcePath: string
): Promise<ArtifactShareComment[]> {
  const absolutePath = await canonicalSourcePath(sourcePath)
  const comments = (await findArtifactShareCommentFiles(home, absolutePath))
    .flatMap((file) => file.comments)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  const extension = extname(absolutePath)
  const verify = /^\.html?$/i.test(extension)
    ? verifyHtmlSourceFile
    : /^\.(md|markdown)$/i.test(extension)
      ? verifyMarkdownSourceFile
      : null
  if (!comments.length || !verify) {
    return comments
  }
  const locations = await verify(absolutePath, comments)
  return comments.map((comment, i) => ({ ...comment, sourceLocation: locations[i]! }))
}

export async function deleteArtifactShareFileComments(
  home: string,
  request: ArtifactShareOwnerDeleteCommentsRequest,
  removeReviewNotes: ArtifactShareReviewNoteRemover | undefined
): Promise<{ deletedComments: number; removedNotes: number }> {
  if (Boolean(request.all) === Boolean(request.commentIds)) {
    throw new Error('Pass either comment ids or all, not both or neither.')
  }
  const absolutePath = await canonicalSourcePath(request.sourcePath)
  const ids = request.all ? 'all' : new Set(request.commentIds)
  const removed: string[] = []
  for (const file of await findArtifactShareCommentFiles(home, absolutePath)) {
    const versions = new Map(
      file.comments
        .filter((c) => ids === 'all' || ids.has(c.id))
        .map((c) => [c.id, c.updatedAt ?? c.createdAt])
    )
    if (!versions.size) {
      continue
    }
    const deleted = await deleteArtifactShareComments(
      home,
      file,
      new Set(versions.keys()),
      versions
    )
    removed.push(...deleted.map((comment) => comment.id))
  }
  const removedNotes = removeReviewNotes ? await removeReviewNotes(absolutePath, removed) : 0
  return { deletedComments: removed.length, removedNotes }
}
