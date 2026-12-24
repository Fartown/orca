import { gunzipSync, strFromU8, strToU8 } from 'fflate'
import { BoundedMap } from '../../../../src/shared/collections/bounded-map'
import { PrioritySemaphore } from '../../../../src/shared/concurrency/priority-semaphore'
import type {
  PageFileReply,
  PageModules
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

export type PageFile = { status: number; url: string; type: string; body: Uint8Array }
export const PAGE_REQUEST_METHODS = ['POST', 'PUT', 'PATCH', 'DELETE'] as const
export type PageRequestMethod = (typeof PAGE_REQUEST_METHODS)[number]
/** A request that may change something at a site. */
export type PageRequest = {
  url: string
  method: PageRequestMethod
  headers: Record<string, string>
  body: ArrayBuffer
}

/** What a page's own modules are, and the names its import map gives to addresses. */
export type PageModuleNames = {
  entries: string[]
  sources: string[]
  imports: Record<string, string>
}

/** The web as the pages see it: through the computer, for the phone has no other way there. */
export type PageFiles = {
  /** Asked anew every time, like the request of a script it answers. */
  ask: (url: string, headers: Record<string, string>) => Promise<PageFile>
  /** Goes out once, whatever happens to the phone's connection while it is on its way. */
  send: (request: PageRequest) => Promise<PageFile>
  file: (url: string) => Promise<PageFile>
  /** A style sheet with everything it imports in it. */
  style: (url: string) => Promise<PageFile>
  modules: (names: PageModuleNames) => Promise<PageModules>
}

const ASKED_AT_ONCE = 6
const asking = new PrioritySemaphore(ASKED_AT_ONCE)
/** With base64 around it and what comes along, as much of a body as one message of the app takes. */
const BODY_PART_BYTES = 390_000
/** How often the answer to a request is asked for again after its connection broke. */
const ASKED_AGAIN = 5

/** Scripts and pictures pages come back to, for as long as the app runs. */
const KEPT_BYTES = 24 * 1024 * 1024
const kept = new BoundedMap<string, PageFile>({
  maxEntries: 300,
  maxBytes: KEPT_BYTES,
  sizeOf: ({ body }) => body.length
})
const coming = new Map<string, Promise<PageFile>>()

async function whole(ask: (offset: number) => Promise<PageFileReply>): Promise<PageFile> {
  const parts: Uint8Array[] = []
  let had = 0
  for (;;) {
    const { status, url, type, gzip, size, bodyBase64 } = await ask(had)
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
      return { status, url, type, body: gzip ? gunzipSync(bytes) : bytes }
    }
    if (part.length === 0) {
      throw new Error('page_file_incomplete')
    }
  }
}

async function wholeInTurn(ask: (offset: number) => Promise<PageFileReply>): Promise<PageFile> {
  const release = await asking.acquire(0)
  try {
    return await whole(ask)
  } finally {
    release()
  }
}

/** What was brought before, or what `bring` brings; an answer that says no is not kept. */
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
      if (brought.status < 400) {
        kept.set(key, brought)
      }
      return brought
    })
    .finally(() => coming.delete(key))
  coming.set(key, file)
  return file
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
  const ask: PageFiles['ask'] = async (url, headers) => {
    const client = reachable()
    return wholeInTurn(async (offset) =>
      pageFileRead.interpret(
        await pageFileRead.request(client, { url, headers: { ...own, ...headers }, offset })
      )
    )
  }
  const file: PageFiles['file'] = (url) =>
    remembered(`file ${url}`, () => ask(url, { accept: '*/*' }))
  const send: PageFiles['send'] = async ({ url, method, headers, body }) => {
    const id = randomV4Uuid()
    const bytes = new Uint8Array(body)
    let offset = 0
    for (; bytes.length - offset > BODY_PART_BYTES; offset += BODY_PART_BYTES) {
      const part = encodeBase64Bytes(bytes.subarray(offset, offset + BODY_PART_BYTES))
      pageBodySend.interpret(
        await pageBodySend.request(reachable(), { id, offset, bodyBase64: part })
      )
    }
    let request: Parameters<typeof pageRequestSend.request>[1]['request'] = {
      url,
      method,
      headers: { ...own, ...headers },
      bodyBase64: encodeBase64Bytes(bytes.subarray(offset))
    }
    return whole(async (had) => {
      for (let again = 0; ; again += 1) {
        const params = { id, offset: had, ...(request && { request }) }
        // What may have reached the site never goes out again: from here on only its answer is asked for.
        request = undefined
        const response = await pageRequestSend
          .request(reachable(), params)
          .catch((error: unknown) => {
            if (again === ASKED_AGAIN || (params.request && !isRpcDeliveryUnknown(error))) {
              throw error
            }
            return null
          })
        if (response) {
          return pageRequestSend.interpret(response)
        }
        await contact.back()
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
      const { body } = await remembered(`modules ${JSON.stringify(names)}`, async () => {
        const client = reachable()
        return wholeInTurn(async (offset) =>
          pageModulesRead.interpret(
            await pageModulesRead.request(client, { ...names, headers: own, offset })
          )
        )
      })
      return pageModulesSchema.parse(JSON.parse(strFromU8(body)))
    }
  }
}
