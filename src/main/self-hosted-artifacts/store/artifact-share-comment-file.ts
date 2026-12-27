import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { writeSecureFileAsync } from '../../../shared/secure-storage/secure-file-async-write'
import {
  ArtifactShareComment,
  type ArtifactShareCommentAnchorContext
} from '../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { readVersionedArtifactShareFileAsync } from './artifact-share-json-file'
import { artifactShareCommentsDir } from './artifact-share-store-layout'

const POSITION_EVIDENCE_VERSION = 4
const THREADS_VERSION = 5

function originalVersion(relativePath: string): number {
  return /\.html?$/i.test(relativePath) ? 2 : 3
}

// Older servers strip unknown evidence when they rewrite any comment in this file.
export function commentFileVersion(file: StoredCommentFileShape): number {
  if (
    file.version === THREADS_VERSION ||
    file.comments.some(({ replies, resolvedAt }) => replies?.length || resolvedAt)
  ) {
    return THREADS_VERSION
  }
  if (file.version === POSITION_EVIDENCE_VERSION) {
    return file.version
  }
  const extended = file.comments.some(({ anchorContext }) => {
    const html = anchorContext?.html
    const initial = html?.original?.anchorContext?.html
    return (
      anchorContext?.markdown?.ambiguousAtCapture ||
      anchorContext?.markdown?.span ||
      anchorContext?.markdown?.repeatedInBlockOnly ||
      [html, initial].some(
        (anchor) =>
          anchor?.span ||
          anchor?.hiddenCopies ||
          anchor?.blockIdentity ||
          anchor?.blockOffset !== undefined ||
          anchor?.blockEndOffset !== undefined ||
          anchor?.element?.region
      )
    )
  })
  return extended ? POSITION_EVIDENCE_VERSION : originalVersion(file.relativePath)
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
  const file = await readVersionedArtifactShareFileAsync(path, StoredCommentFile, THREADS_VERSION)
  if (
    file &&
    file.version < POSITION_EVIDENCE_VERSION &&
    file.version > originalVersion(file.relativePath)
  ) {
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

export async function writeCommentData(path: string, data: object): Promise<void> {
  await writeSecureFileAsync(path, JSON.stringify(data, null, 2), { durable: true })
}

export function compactAnchorContext(
  context: ArtifactShareCommentAnchorContext | undefined
): ArtifactShareCommentAnchorContext | undefined {
  if (!context) {
    return undefined
  }
  const compacted: ArtifactShareCommentAnchorContext = {
    ...(context.html ? { html: context.html } : {}),
    ...(context.image ? { image: context.image } : {}),
    ...(context.markdown ? { markdown: context.markdown } : {}),
    ...(context.offset !== undefined ? { offset: context.offset } : {}),
    ...(context.prefix ? { prefix: context.prefix } : {}),
    ...(context.suffix ? { suffix: context.suffix } : {}),
    ...(context.heading ? { heading: context.heading } : {})
  }
  return Object.keys(compacted).length > 0 ? compacted : undefined
}
