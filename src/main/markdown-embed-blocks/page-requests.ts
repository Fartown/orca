import { BoundedMap } from '../../shared/collections/bounded-map'
import {
  PAGE_REQUEST_NOT_SENT,
  type PageFileReply
} from '../../shared/markdown-embed-blocks/page-file-reply'
import { holdForPhone } from './held-for-phone'
import { createPageFileReplies, type PageFileAnswer } from './page-file-replies'

const BODY_MAX_BYTES = 24 * 1024 * 1024
/** More than all phones send while one message is held up on its way. */
const SENT_REMEMBERED = 10_000

type Body = { parts: Buffer[]; size: number }
/** The end of a body, or all of it, and how many bytes there are in the whole. */
type EndOfBody = { bodyBase64?: string; bodySize: number }

/**
 * Requests that may change something at a site. Each has a key of its own and is sent once, however
 * often its answer is asked for: in parts, again after a lost connection, or while it is on its way.
 */
export function createPageRequests<Request extends EndOfBody>(
  send: (request: Request, body: Buffer) => Promise<PageFileAnswer | null>
) {
  const bodies = holdForPhone<Body>(({ size }) => size)
  const reply = createPageFileReplies()
  // Kept apart from the answers, which are let go: the same message may arrive later still.
  const sent = new BoundedMap<string, true>({ maxEntries: SENT_REMEMBERED })

  const sendOnce = async (key: string, request: Request): Promise<PageFileAnswer | null> => {
    if (sent.has(key)) {
      throw new Error('page_request_sent_before')
    }
    const { parts, size } = bodies.get(key) ?? { parts: [], size: 0 }
    const end = Buffer.from(request.bodyBase64 ?? '', 'base64')
    if (size + end.length !== request.bodySize) {
      throw new Error(PAGE_REQUEST_NOT_SENT)
    }
    sent.set(key, true)
    bodies.drop(key)
    return send(request, Buffer.concat([...parts, end]))
  }
  return {
    /** Takes a part of a body that comes ahead of its request. */
    addToBody(key: string, offset: number, part: Buffer): void {
      const { parts, size } = bodies.get(key) ?? { parts: [], size: 0 }
      if (offset + part.length <= size) {
        return
      }
      if (offset !== size || size + part.length > BODY_MAX_BYTES) {
        throw new Error(PAGE_REQUEST_NOT_SENT)
      }
      bodies.set(key, { parts: [...parts, part], size: size + part.length })
    },
    /** A part of the site's answer. Without `request` nothing is sent for it. */
    answer: (key: string, offset: number, request?: Request): Promise<PageFileReply> =>
      reply(key, offset, request && (() => sendOnce(key, request)))
  }
}
