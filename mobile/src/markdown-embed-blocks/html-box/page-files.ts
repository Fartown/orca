import { gunzipSync, strFromU8, strToU8 } from 'fflate'
import { BoundedMap } from '../../../../src/shared/collections/bounded-map'
import { PrioritySemaphore } from '../../../../src/shared/concurrency/priority-semaphore'
import type {
  PageFileReply,
  PageModules
} from '../../../../src/shared/markdown-embed-blocks/page-file-reply'
import { decodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { pageFileRead, pageModulesRead, pageModulesSchema } from './page-file-operations'
import { wholeSheet } from './sheet-text'

export type PageFile = { status: number; url: string; type: string; body: Uint8Array }
type Sender = Parameters<typeof pageFileRead.request>[0]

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
  file: (url: string) => Promise<PageFile>
  /** A style sheet with everything it imports in it. */
  style: (url: string) => Promise<PageFile>
  modules: (names: PageModuleNames) => Promise<PageModules>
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
const coming = new Map<string, Promise<PageFile>>()

async function whole(ask: (offset: number) => Promise<PageFileReply>): Promise<PageFile> {
  const release = await asking.acquire(0)
  try {
    const parts: Uint8Array[] = []
    let had = 0
    for (;;) {
      const { status, url, type, gzip, size, bodyBase64 } = await ask(had)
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

/** `reachable` answers with the computer while the phone is in contact with it. */
export function pageFilesFrom(reachable: () => Sender | null): PageFiles {
  // Sites pick what to send by the browser that asks: which fonts, which JavaScript.
  const own = { 'user-agent': navigator.userAgent, 'accept-language': navigator.language }
  const ask: PageFiles['ask'] = async (url, headers) => {
    const client = reachable()
    if (!client) {
      throw new Error('page_file_unavailable')
    }
    return whole(async (offset) =>
      pageFileRead.interpret(
        await pageFileRead.request(client, { url, headers: { ...own, ...headers }, offset })
      )
    )
  }
  const file: PageFiles['file'] = (url) =>
    remembered(`file ${url}`, () => ask(url, { accept: '*/*' }))
  return {
    ask,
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
        if (!client) {
          throw new Error('page_file_unavailable')
        }
        return whole(async (offset) =>
          pageModulesRead.interpret(
            await pageModulesRead.request(client, { ...names, headers: own, offset })
          )
        )
      })
      return pageModulesSchema.parse(JSON.parse(strFromU8(body)))
    }
  }
}
