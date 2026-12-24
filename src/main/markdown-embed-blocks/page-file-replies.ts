import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import {
  beforeDeadline,
  DEADLINE_PASSED,
  monotonicNow
} from '../../shared/concurrency/deadline-settle-notifier'
import type { PageFileReply } from '../../shared/markdown-embed-blocks/page-file-reply'
import { holdForPhone } from './held-for-phone'

/** Bytes of a file in one reply; with base64 around them they stay below what a socket takes at once. */
const PART_BYTES = 2_250_000
/** Shorter than a phone waits for one reply. */
const REPLY_WAIT_MS = 20_000
const NOT_YET: PageFileReply = {
  status: 0,
  url: '',
  type: '',
  headers: {},
  gzip: false,
  size: 0,
  bodyBase64: ''
}
/** These are packed already. */
const PACKED =
  /^(?:image\/(?!svg|bmp)|audio\/|video\/|font\/woff|application\/(?:font-woff|zip|gzip))/i

const packed = promisify(gzip)

export type PageFileAnswer = Pick<PageFileReply, 'status' | 'url' | 'type' | 'headers'> & {
  body: Buffer
}
type Sendable = Omit<PageFileReply, 'bodyBase64'> & { bytes: Buffer }

async function pack({ body, ...rest }: PageFileAnswer): Promise<Sendable> {
  const smaller = PACKED.test(rest.type) || body.length < 1024 ? body : await packed(body)
  const bytes = smaller.length < body.length ? smaller : body
  return { ...rest, bytes, gzip: bytes !== body, size: bytes.length }
}

/**
 * Replies with answers in as many parts as they need. `bring` gets an answer, null when there is none;
 * whoever has nothing to bring asks for one under way or here already, any part of it, and again.
 */
export function createPageFileReplies(): (
  key: string,
  offset: number,
  bring?: () => Promise<PageFileAnswer | null>
) => Promise<PageFileReply> {
  const held = holdForPhone<Sendable>(({ bytes }) => bytes.length)
  const coming = new Map<string, Promise<Sendable>>()
  const begin = (key: string, bring: () => Promise<PageFileAnswer | null>): Promise<Sendable> => {
    const file = bring()
      .then(async (answer) => {
        if (!answer) {
          throw new Error('page_file_unavailable')
        }
        const sendable = await pack(answer)
        held.set(key, sendable)
        return sendable
      })
      .finally(() => coming.delete(key))
    coming.set(key, file)
    return file
  }
  return async (key, offset, bring) => {
    const wanted = held.get(key) ?? coming.get(key) ?? (bring && begin(key, bring))
    if (!wanted) {
      throw new Error('page_file_gone')
    }
    const file = await beforeDeadline(Promise.resolve(wanted), monotonicNow() + REPLY_WAIT_MS)
    if (file === DEADLINE_PASSED) {
      return NOT_YET
    }
    const { bytes, ...rest } = file
    return {
      ...rest,
      bodyBase64: bytes.subarray(offset, offset + PART_BYTES).toString('base64')
    }
  }
}
