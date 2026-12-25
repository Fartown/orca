import { gunzipSync } from 'fflate'
import { BoundedMap } from '../../../../src/shared/collections/bounded-map'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../../src/shared/concurrency/abort-signal-reason'
import { PrioritySemaphore } from '../../../../src/shared/concurrency/priority-semaphore'
import { PromiseSettlementWaiters } from '../../../../src/shared/concurrency/promise-settlement-waiters'
import {
  PAGE_FILE_PARTIAL,
  type PageFileReply
} from '../../../../src/shared/markdown-embed-blocks/page-file-reply'
import { decodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'

export type PageFile = Pick<PageFileReply, 'status' | 'url' | 'type' | 'headers'> & {
  body: Uint8Array
}

const ASKED_AT_ONCE = 6
const asking = new PrioritySemaphore(ASKED_AT_ONCE)

/** Scripts and pictures pages come back to, for as long as the app runs. */
const KEPT_BYTES = 24 * 1024 * 1024
const kept = new BoundedMap<string, PageFile>({
  maxEntries: 300,
  maxBytes: KEPT_BYTES,
  sizeOf: ({ body }) => body.length
})
type Read = { waiters: PromiseSettlementWaiters<PageFile>; ended: AbortController }
/** One for all who want the same at once. */
const coming = new Map<string, Read>()

/** The first message says what is asked for; the later ones name it by its id alone. */
type AskForPart = (offset: number, isFirst: boolean) => Promise<PageFileReply>

/** An answer that came in parts. */
export async function whole(ask: AskForPart): Promise<PageFile> {
  const parts: Uint8Array[] = []
  let had = 0
  for (let isFirst = true; ; isFirst = false) {
    const { status, url, type, headers, gzip, size, bodyBase64 } = await ask(had, isFirst)
    if (status === 0) {
      continue
    }
    const part = decodeBase64Bytes(bodyBase64)
    parts.push(part)
    had += part.length
    if (had >= size) {
      const bytes = new Uint8Array(had)
      let at = 0
      for (const each of parts) {
        bytes.set(each, at)
        at += each.length
      }
      return { status, url, type, headers, body: gzip ? gunzipSync(bytes) : bytes }
    }
    if (part.length === 0) {
      throw new Error('page_file_incomplete')
    }
  }
}

/** Once `signal` says that nobody waits for it, it makes room at once and asks for nothing more. */
export async function wholeInTurn(ask: AskForPart, signal?: AbortSignal): Promise<PageFile> {
  const release = await asking.acquire(0, signal)
  try {
    return await whole(async (offset, isFirst) => {
      throwIfSignalAborted(signal)
      return waitForPromiseWithSignal(ask(offset, isFirst), signal)
    })
  } finally {
    release()
  }
}

type Bring = (ended: AbortSignal) => Promise<PageFile>

function begin(key: string, bring: Bring): Read {
  const ended = new AbortController()
  const file = bring(ended.signal).then((brought) => {
    if (brought.status < 400 && brought.status !== PAGE_FILE_PARTIAL) {
      kept.set(key, brought)
    }
    return brought
  })
  const read: Read = {
    ended,
    waiters: new PromiseSettlementWaiters(file, () => {
      if (coming.get(key) === read) {
        coming.delete(key)
      }
    })
  }
  coming.set(key, read)
  return read
}

/** What was brought before, or what `bring` brings; an answer that says no, or lacks a part, is not kept. */
export async function remembered(
  key: string,
  bring: Bring,
  signal?: AbortSignal
): Promise<PageFile> {
  const known = kept.get(key)
  if (known) {
    return known
  }
  const { waiters, ended } = coming.get(key) ?? begin(key, bring)
  return waiters.wait({
    signal,
    onAbandon() {
      if (waiters.waiterCount === 0) {
        coming.delete(key)
        ended.abort()
      }
    }
  })
}
