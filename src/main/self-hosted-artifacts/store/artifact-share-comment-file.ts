import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { ArtifactShareComment } from '../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { readVersionedArtifactShareFileAsync } from './artifact-share-json-file'
import { artifactShareCommentsDir } from './artifact-share-store-layout'

export function commentFileVersion(relativePath: string): number {
  return /\.html?$/i.test(relativePath) ? 2 : 3
}
const StoredCommentFile = lazyZodSchema(() =>
  z.object({
    version: z.number().int(),
    rootPath: z.string().min(1),
    relativePath: z.string().min(1),
    // Why the plain schema: unknown fields from earlier versions (an author token hash) are dropped.
    comments: z.array(ArtifactShareComment),
    receipts: z
      .array(z.object({ operation: z.string(), fingerprint: z.string(), id: z.string() }))
      .optional(),
    /** Removed comment ids, so the Orca that imported them also removes their review notes. */
    deletedIds: z.array(z.string()).optional()
  })
)
export type StoredCommentFileShape = z.infer<typeof StoredCommentFile>

export type StoredArtifactShareCommentFile = {
  rootPath: string
  relativePath: string
  comments: ArtifactShareComment[]
  deletedIds: string[]
}

export type ArtifactShareCommentTarget = { rootPath: string; relativePath: string }

export async function readComments(path: string): Promise<StoredCommentFileShape | null> {
  const file = await readVersionedArtifactShareFileAsync(path, StoredCommentFile, 3)
  if (file && file.version > commentFileVersion(file.relativePath)) {
    throw new Error('Update Orca to read this newer comment file.')
  }
  return file
}

/** Keyed by workspace folder, not token, so comments outlive stopping and re-sharing a workspace. */
export function commentFilePath(home: string, target: ArtifactShareCommentTarget): string {
  const key = createHash('sha256')
    .update(`${target.rootPath}\0${target.relativePath}`)
    .digest('hex')
    .slice(0, 32)
  return join(artifactShareCommentsDir(home), `${key}.json`)
}

export function toFile(stored: StoredCommentFileShape): StoredArtifactShareCommentFile {
  return {
    rootPath: stored.rootPath,
    relativePath: stored.relativePath,
    comments: stored.comments,
    deletedIds: stored.deletedIds ?? []
  }
}
