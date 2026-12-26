import { open } from 'node:fs/promises'
import { posix } from 'node:path'
import { readRasterImageDimensions } from '../../../shared/file-preview/raster-image-dimensions'
import { isUnsafeArtifactSharePathSegment } from '../../../shared/self-hosted-artifacts/artifact-share-url'
import { resolveArtifactShareRequestFile } from './artifact-share-request-path'

/** The size is near the start of a file, after what a camera says about the photo. */
const HEAD_BYTES = 256 * 1024
const MAX_IMAGES = 200
const SOURCES = [
  /!\[[^\]]*\]\(\s*<?([^)\s>]+)/g,
  /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi,
  /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/gm
]

async function readHead(path: string): Promise<Uint8Array> {
  const file = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await file.close()
  }
}

/** How large the images of a document are, by what it calls them, to keep their place until they come. */
export async function readSharedImageSizes(
  rootPath: string,
  relativePath: string,
  markdown: string
): Promise<Record<string, [width: number, height: number]>> {
  const sources = new Set(
    SOURCES.flatMap((pattern) => Array.from(markdown.matchAll(pattern), ([, source]) => source!))
  )
  const local = [...sources]
    .filter((source) => !/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(source))
    .slice(0, MAX_IMAGES)
  const sizes = await Promise.all(
    local.map(async (source): Promise<[string, [number, number]][]> => {
      try {
        const path = posix.join(
          posix.dirname(relativePath),
          decodeURIComponent(source.replace(/[?#].*$/, ''))
        )
        // The same check as for opening it.
        const segments = path.split('/')
        const file = segments.some(isUnsafeArtifactSharePathSegment)
          ? null
          : await resolveArtifactShareRequestFile(rootPath, segments)
        const size = file && readRasterImageDimensions(await readHead(file.absolutePath))
        return size ? [[source, [size.width, size.height]]] : []
      } catch {
        return []
      }
    })
  )
  return Object.fromEntries(sizes.flat())
}
