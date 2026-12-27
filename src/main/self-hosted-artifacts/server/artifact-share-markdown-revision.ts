import { createHash } from 'node:crypto'
import { open, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ArtifactShareCommentTarget } from '../store/artifact-share-comments'

export function markdownRevision(markdown: string): string {
  return createHash('sha256').update(markdown).digest('hex')
}

/** A position is relative to the document the reader actually saw, even after a long edit. */
export async function currentMarkdownRevision(
  target: ArtifactShareCommentTarget,
  expected: string | string[] | undefined
): Promise<boolean> {
  if (typeof expected !== 'string' || !/^[0-9a-f]{64}$/.test(expected)) {
    return false
  }
  const handle = await open(join(target.rootPath, target.relativePath), 'r')
  try {
    const before = await handle.stat()
    if (!before.isFile()) {
      return false
    }
    const hash = createHash('sha256')
    const stream = handle.createReadStream({ autoClose: false, encoding: 'utf8' })
    for await (const chunk of stream) {
      hash.update(chunk)
    }
    const after = await lstat(join(target.rootPath, target.relativePath))
    return (
      after.isFile() &&
      before.dev === after.dev &&
      before.ino === after.ino &&
      before.ctimeMs === after.ctimeMs &&
      before.size === after.size &&
      hash.digest('hex') === expected
    )
  } finally {
    await handle.close()
  }
}
