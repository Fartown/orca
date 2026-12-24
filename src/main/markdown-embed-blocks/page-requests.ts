import { BoundedMap } from '../../shared/collections/bounded-map'
import type { PageFileAnswer } from './page-file-replies'

/** How long a phone that lost its connection has to come back. */
const HELD_MS = 60_000
const HELD_MAX_BYTES = 64 * 1024 * 1024
const BODY_MAX_BYTES = 24 * 1024 * 1024

type Body = { parts: Buffer[]; size: number }

/**
 * Requests that may change something at a site. Each has a key of its own and is sent once, however
 * often its answer is asked for: in parts, again after a lost connection, or while it is on its way.
 */
export function createPageRequests<Request>(
  send: (request: Request, body: Buffer) => Promise<PageFileAnswer | null>
) {
  const bodies = new BoundedMap<string, Body>({
    maxEntries: 100,
    maxBytes: HELD_MAX_BYTES,
    sizeOf: ({ size }) => size
  })
  const underWay = new Map<string, Promise<PageFileAnswer | null>>()
  const answers = new BoundedMap<string, { answer: PageFileAnswer | null }>({
    maxEntries: 1000,
    maxBytes: HELD_MAX_BYTES,
    sizeOf: ({ answer }) => answer?.body.length ?? 0
  })
  const forget = (held: { delete: (key: string) => unknown }, key: string): void => {
    setTimeout(() => held.delete(key), HELD_MS).unref()
  }
  return {
    /** Takes a part of a body that comes ahead of its request. */
    addToBody(key: string, offset: number, part: Buffer): void {
      const { parts, size } = bodies.get(key) ?? { parts: [], size: 0 }
      if (offset + part.length <= size) {
        return
      }
      if (offset !== size || size + part.length > BODY_MAX_BYTES) {
        throw new Error('page_request_body_refused')
      }
      bodies.set(key, { parts: [...parts, part], size: size + part.length })
      if (size === 0) {
        forget(bodies, key)
      }
    },
    /** The site's answer, null when there was none. Without `request` nothing is sent for it. */
    async answer(
      key: string,
      request?: Request,
      rest: Buffer = Buffer.alloc(0)
    ): Promise<PageFileAnswer | null> {
      const had = answers.get(key)
      if (had) {
        return had.answer
      }
      const coming = underWay.get(key)
      if (coming || request === undefined) {
        if (!coming) {
          throw new Error('page_request_unknown')
        }
        return coming
      }
      const body = Buffer.concat([...(bodies.get(key)?.parts ?? []), rest])
      bodies.delete(key)
      const sending = send(request, body)
        .catch(() => null)
        .then((answer) => {
          underWay.delete(key)
          answers.set(key, { answer })
          forget(answers, key)
          return answer
        })
      underWay.set(key, sending)
      return sending
    }
  }
}
