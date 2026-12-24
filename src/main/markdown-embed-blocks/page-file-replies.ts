import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import type { PageFileReply } from '../../shared/markdown-embed-blocks/page-file-reply'

/** Bytes of a file in one reply; with base64 around them they stay below what a socket takes at once. */
const PART_BYTES = 2_250_000
const HELD_MS = 60_000
const HELD_MAX_BYTES = 64 * 1024 * 1024
/** These are packed already. */
const PACKED =
  /^(?:image\/(?!svg|bmp)|audio\/|video\/|font\/woff|application\/(?:font-woff|zip|gzip))/i

const packed = promisify(gzip)

export type PageFileAnswer = { status: number; url: string; type: string; body: Buffer }
type Sendable = Omit<PageFileReply, 'bodyBase64'> & { bytes: Buffer }

/** Replies with files in as many parts as they need, holding on to one until its last part is asked for. */
export function createPageFileReplies(): (
  key: string,
  offset: number,
  answer: () => Promise<PageFileAnswer>
) => Promise<PageFileReply> {
  const held = new Map<string, { file: Sendable; expires: NodeJS.Timeout }>()
  const drop = (key: string): void => {
    clearTimeout(held.get(key)?.expires)
    held.delete(key)
  }
  const hold = (key: string, file: Sendable): void => {
    drop(key)
    let room = HELD_MAX_BYTES - file.bytes.length
    for (const [other, { file: kept }] of Array.from(held).toReversed()) {
      room -= kept.bytes.length
      if (room < 0) {
        drop(other)
      }
    }
    held.set(key, { file, expires: setTimeout(() => held.delete(key), HELD_MS).unref() })
  }
  const pack = async ({ body, ...rest }: PageFileAnswer): Promise<Sendable> => {
    const smaller = PACKED.test(rest.type) || body.length < 1024 ? body : await packed(body)
    const bytes = smaller.length < body.length ? smaller : body
    return { ...rest, bytes, gzip: bytes !== body, size: bytes.length }
  }
  return async (key, offset, answer) => {
    const file = offset === 0 ? await pack(await answer()) : held.get(key)?.file
    if (!file) {
      throw new Error('page_file_gone')
    }
    const end = offset + PART_BYTES
    if (end >= file.size) {
      drop(key)
    } else if (offset === 0) {
      hold(key, file)
    }
    const { bytes, ...rest } = file
    return { ...rest, bodyBase64: bytes.subarray(offset, end).toString('base64') }
  }
}
