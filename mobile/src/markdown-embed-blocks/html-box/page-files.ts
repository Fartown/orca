import { gunzipSync, strFromU8, strToU8 } from 'fflate'
import { BoundedMap } from '../../../../src/shared/collections/bounded-map'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../../src/shared/concurrency/abort-signal-reason'
import { PrioritySemaphore } from '../../../../src/shared/concurrency/priority-semaphore'
import { sharedPromiseSettlementWaiters } from '../../../../src/shared/concurrency/promise-settlement-waiters'
import {
  PAGE_FILE_PARTIAL,
  PAGE_REQUEST_NOT_SENT,
  type PageFileReply,
  type PageModules
} from '../../../../src/shared/markdown-embed-blocks/page-file-reply'
import { randomV4Uuid } from '../../platform/random-v4-uuid'
import { decodeBase64Bytes, encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import {
  pageBodySend,
  pageFileRead,
  pageModulesRead,
  pageModulesSchema,
  pageRequestSend
} from './page-file-operations'
import { wholeSheet } from './sheet-text'
import type { PageContact } from './use-page-contact'

export type PageFile = Pick<PageFileReply, 'status' | 'url' | 'type' | 'headers'> & {
  body: Uint8Array
}
export const PAGE_REQUEST_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'] as const
export type PageRequestMethod = (typeof PAGE_REQUEST_METHODS)[number]
/** A request that may change something at a site. */
export type PageRequest = {
  url: string
  method: PageRequestMethod
  headers: Record<string, string>
  body: ArrayBuffer
}

/** A request that did not get to its site, so that the reader may well send it again. */
export class PageRequestNotSentError extends Error {
  constructor(cause: unknown) {
    super(PAGE_REQUEST_NOT_SENT, { cause })
  }
}

/** What a page's own modules are, and the names its import map gives to addresses. */
export type PageModuleNames = {
  /** Where the page's own addresses start from, when it says so. */
  base?: string
  entries: string[]
  sources: string[]
  imports: Record<string, string>
}

/** The web as the pages see it: through the computer, for the phone has no other way there. */
export type PageFiles = {
  /** Asked anew every time, like the request of a script it answers. */
  ask: (url: string, headers: Record<string, string>, method?: 'GET' | 'HEAD') => Promise<PageFile>
  /** Goes out once, whatever happens to the phone's connection while it is on its way. */
  send: (request: PageRequest, signal: AbortSignal) => Promise<PageFile>
  file: (url: string) => Promise<PageFile>
  /** A style sheet with everything it imports in it. */
  style: (url: string) => Promise<PageFile>
  modules: (names: PageModuleNames) => Promise<PageModules>
}

const ASKED_AT_ONCE = 6
const asking = new PrioritySemaphore(ASKED_AT_ONCE)
/** With base64 around it and what comes along, as much of a body as one message of the app takes. */
const BODY_PART_BYTES = 390_000
/** How long a phone out of contact waits to be back for an answer; the computer keeps it no longer. */
const BACK_WITHIN_MS = 60_000

/** Scripts and pictures pages come back to, for as long as the app runs. */
const KEPT_BYTES = 24 * 1024 * 1024
const kept = new BoundedMap<string, PageFile>({
  maxEntries: 300,
  maxBytes: KEPT_BYTES,
  sizeOf: ({ body }) => body.length
})
const coming = new Map<string, Promise<PageFile>>()

/** The first message says what is asked for; the later ones name it by its id alone. */
type AskForPart = (offset: number, isFirst: boolean) => Promise<PageFileReply>

async function whole(ask: AskForPart): Promise<PageFile> {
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

async function wholeInTurn(ask: AskForPart): Promise<PageFile> {
  const release = await asking.acquire(0)
  try {
    return await whole(ask)
  } finally {
    release()
  }
}

/** What was brought before, or what `bring` brings; an answer that says no, or lacks a part, is not kept. */
function remembered(key: string, bring: () => Promise<PageFile>): Promise<PageFile> {
  const known = kept.get(key)
  if (known) {
    return Promise.resolve(known)
  }
  const underWay = coming.get(key)
  if (underWay) {
    return underWay
  }
  const file = bring()
    .then((brought) => {
      if (brought.status < 400 && brought.status !== PAGE_FILE_PARTIAL) {
        kept.set(key, brought)
      }
      return brought
    })
    .finally(() => coming.delete(key))
  coming.set(key, file)
  return file
}

function readAnswer(response: Parameters<typeof pageRequestSend.interpret>[0]): PageFileReply {
  try {
    return pageRequestSend.interpret(response)
  } catch (error) {
    const isUnsent = error instanceof Error && error.message === PAGE_REQUEST_NOT_SENT
    throw isUnsent ? new PageRequestNotSentError(error) : error
  }
}

export function pageFilesFrom(contact: PageContact): PageFiles {
  // Sites pick what to send by the browser that asks: which fonts, which JavaScript.
  const own = { 'user-agent': navigator.userAgent, 'accept-language': navigator.language }
  const reachable = () => {
    const client = contact.client()
    if (!client) {
      throw new Error('page_file_unavailable')
    }
    return client
  }
  const ask: PageFiles['ask'] = async (url, headers, method) => {
    const id = randomV4Uuid()
    const asked = { url, method, headers: { ...own, ...headers } }
    return wholeInTurn(async (offset, isFirst) =>
      pageFileRead.interpret(
        await pageFileRead.request(reachable(), { id, offset, file: isFirst ? asked : undefined })
      )
    )
  }
  const file: PageFiles['file'] = (url) =>
    remembered(`file ${url}`, () => ask(url, { accept: '*/*' }))
  const sendAhead = async (id: string, body: Uint8Array, signal: AbortSignal): Promise<void> => {
    for (let offset = 0; offset < body.length; offset += BODY_PART_BYTES) {
      throwIfSignalAborted(signal)
      const bodyBase64 = encodeBase64Bytes(body.subarray(offset, offset + BODY_PART_BYTES))
      pageBodySend.interpret(await pageBodySend.request(reachable(), { id, offset, bodyBase64 }))
    }
    throwIfSignalAborted(signal)
  }
  const send: PageFiles['send'] = async ({ url, method, headers, body }, signal) => {
    const id = randomV4Uuid()
    const bytes = new Uint8Array(body)
    const ahead = Math.max(0, Math.ceil(bytes.length / BODY_PART_BYTES) - 1) * BODY_PART_BYTES
    await sendAhead(id, bytes.subarray(0, ahead), signal).catch((error: unknown) => {
      throw new PageRequestNotSentError(error)
    })
    const request = {
      url,
      method,
      headers: { ...own, ...headers },
      bodyBase64: encodeBase64Bytes(bytes.subarray(ahead)),
      bodySize: bytes.length
    }
    return whole(async (offset, isFirst) => {
      // What may have reached the site never goes out again: from then on only its answer is asked for.
      for (let sent = isFirst ? request : undefined; ; sent = undefined) {
        // Taken before asking: the phone may be back by the time it learns that it was gone.
        const back = contact.back()
        const asked = async () =>
          pageRequestSend.request(reachable(), { id, offset, request: sent })
        const response = await waitForPromiseWithSignal(asked(), signal).catch((error: unknown) => {
          throwIfSignalAborted(signal)
          if (sent && !isRpcDeliveryUnknown(error)) {
            throw new PageRequestNotSentError(error)
          }
          return null
        })
        if (response) {
          return readAnswer(response)
        }
        await sharedPromiseSettlementWaiters(back).wait({ signal, timeoutMs: BACK_WITHIN_MS })
      }
    })
  }
  return {
    ask,
    send,
    file,
    style: (url) =>
      remembered(`style ${url}`, async () => {
        const sheet = await file(url)
        const text = await wholeSheet(new TextDecoder().decode(sheet.body), sheet.url, file, [url])
        return { ...sheet, type: 'text/css;charset=utf-8', body: strToU8(text) }
      }),
    async modules(names) {
      const { body } = await remembered(`modules ${JSON.stringify(names)}`, () => {
        const id = randomV4Uuid()
        const page = { ...names, headers: own }
        return wholeInTurn(async (offset, isFirst) =>
          pageModulesRead.interpret(
            await pageModulesRead.request(reachable(), {
              id,
              offset,
              page: isFirst ? page : undefined
            })
          )
        )
      })
      return pageModulesSchema.parse(JSON.parse(strFromU8(body)))
    }
  }
}
