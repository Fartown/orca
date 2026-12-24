import { strFromU8, strToU8 } from 'fflate'
import {
  throwIfSignalAborted,
  waitForPromiseWithSignal
} from '../../../../src/shared/concurrency/abort-signal-reason'
import {
  beforeDeadline,
  DEADLINE_PASSED,
  monotonicNow
} from '../../../../src/shared/concurrency/deadline-settle-notifier'
import { sharedPromiseSettlementWaiters } from '../../../../src/shared/concurrency/promise-settlement-waiters'
import {
  PAGE_FILE_PARTIAL,
  PAGE_REQUEST_NOT_SENT,
  type PageFileReply,
  type PageModules
} from '../../../../src/shared/markdown-embed-blocks/page-file-reply'
import { randomV4Uuid } from '../../platform/random-v4-uuid'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import {
  pageBodySend,
  pageFileRead,
  pageModulesRead,
  pageModulesSchema,
  pageRequestSend
} from './page-file-operations'
import { remembered, whole, wholeInTurn, type PageFile } from './page-file-reads'
import { wholeSheet } from './sheet-text'
import type { PageContact } from './use-page-contact'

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
  send: (request: PageRequest) => Promise<PageFile>
  file: (url: string) => Promise<PageFile>
  /** A style sheet with everything it imports in it. */
  style: (url: string) => Promise<PageFile>
  modules: (names: PageModuleNames) => Promise<PageModules>
}

/** With base64 around it and what comes along, as much of a body as one message of the app takes. */
const BODY_PART_BYTES = 390_000
/** The connection gives up sooner: an answer still not here got lost between the app and its page. */
const LOST_AFTER_MS = 40_000
/** How long a phone out of contact waits to be back for an answer; the computer keeps it no longer. */
const BACK_WITHIN_MS = 60_000
/** The app holds no message until the phone is back: by then the page may be gone, or was told otherwise. */
const NOW_OR_NEVER = { failWhenDisconnected: true }

const inTime = <Answer>(answer: Promise<Answer>): Promise<Answer | typeof DEADLINE_PASSED> =>
  beforeDeadline(answer, monotonicNow() + LOST_AFTER_MS)

async function orFail<Answer>(answer: Promise<Answer>): Promise<Answer> {
  const had = await inTime(answer)
  if (had === DEADLINE_PASSED) {
    throw new Error('page_file_unavailable')
  }
  return had
}

function readAnswer(response: Parameters<typeof pageRequestSend.interpret>[0]): PageFileReply {
  try {
    return pageRequestSend.interpret(response)
  } catch (error) {
    const isUnsent = error instanceof Error && error.message === PAGE_REQUEST_NOT_SENT
    throw isUnsent ? new PageRequestNotSentError(error) : error
  }
}

/** `signal` says that the page they are for is gone. */
export function pageFilesFrom(contact: PageContact, signal?: AbortSignal): PageFiles {
  // Sites pick what to send by the browser that asks: which fonts, which JavaScript.
  const own = { 'user-agent': navigator.userAgent, 'accept-language': navigator.language }
  const reachable = () => {
    const client = contact.client()
    if (!client) {
      throw new Error('page_file_unavailable')
    }
    return client
  }
  const read = (
    asked: { url: string; method?: 'GET' | 'HEAD'; headers: Record<string, string> },
    until?: AbortSignal
  ): Promise<PageFile> => {
    const id = randomV4Uuid()
    const file = { ...asked, headers: { ...own, ...asked.headers } }
    return wholeInTurn(async (offset, isFirst) => {
      const params = { id, offset, file: isFirst ? file : undefined }
      return pageFileRead.interpret(
        await orFail(pageFileRead.request(reachable(), params, NOW_OR_NEVER))
      )
    }, until)
  }
  const file = (url: string, until = signal): Promise<PageFile> =>
    remembered(`file ${url}`, (ended) => read({ url, headers: { accept: '*/*' } }, ended), until)
  const sendAhead = async (id: string, body: Uint8Array): Promise<void> => {
    for (let offset = 0; offset < body.length; offset += BODY_PART_BYTES) {
      throwIfSignalAborted(signal)
      const bodyBase64 = encodeBase64Bytes(body.subarray(offset, offset + BODY_PART_BYTES))
      const params = { id, offset, bodyBase64 }
      pageBodySend.interpret(await orFail(pageBodySend.request(reachable(), params, NOW_OR_NEVER)))
    }
    throwIfSignalAborted(signal)
  }
  const send: PageFiles['send'] = async ({ url, method, headers, body }) => {
    const id = randomV4Uuid()
    const bytes = new Uint8Array(body)
    const ahead = Math.max(0, Math.ceil(bytes.length / BODY_PART_BYTES) - 1) * BODY_PART_BYTES
    await sendAhead(id, bytes.subarray(0, ahead)).catch((error: unknown) => {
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
      for (let asks = 0; ; asks += 1) {
        // What may have reached the site never goes out again: from then on only its answer is asked for.
        const sent = isFirst && asks === 0 ? request : undefined
        // Taken before asking: the phone may be back by the time it learns that it was gone.
        const back = contact.back()
        const asked = async () =>
          pageRequestSend.request(reachable(), { id, offset, request: sent }, NOW_OR_NEVER)
        const response = await waitForPromiseWithSignal(inTime(asked()), signal).catch(
          (error: unknown) => {
            throwIfSignalAborted(signal)
            if (sent && !isRpcDeliveryUnknown(error)) {
              throw new PageRequestNotSentError(error)
            }
            return null
          }
        )
        if (response && response !== DEADLINE_PASSED) {
          return readAnswer(response)
        }
        // An answer lost on the phone is still at the computer: it is asked for right away, if only once.
        if (response === null || asks > 0) {
          await sharedPromiseSettlementWaiters(back).wait({ signal, timeoutMs: BACK_WITHIN_MS })
        }
      }
    })
  }
  return {
    ask: (url, headers, method) => read({ url, method, headers }, signal),
    send,
    file,
    style: (url) =>
      remembered(
        `style ${url}`,
        async (ended) => {
          const part = (address: string): Promise<PageFile> => file(address, ended)
          const sheet = await part(url)
          if (sheet.status >= 400) {
            return sheet
          }
          const written = new TextDecoder().decode(sheet.body)
          const { text, isWhole } = await wholeSheet(written, sheet.url, part, [url])
          const status = isWhole ? sheet.status : PAGE_FILE_PARTIAL
          return { ...sheet, status, type: 'text/css;charset=utf-8', body: strToU8(text) }
        },
        signal
      ),
    async modules(names) {
      const id = randomV4Uuid()
      const page = { ...names, headers: own }
      const { body } = await remembered(
        `modules ${JSON.stringify(names)}`,
        (ended) =>
          wholeInTurn(async (offset, isFirst) => {
            const params = { id, offset, page: isFirst ? page : undefined }
            return pageModulesRead.interpret(
              await orFail(pageModulesRead.request(reachable(), params, NOW_OR_NEVER))
            )
          }, ended),
        signal
      )
      return pageModulesSchema.parse(JSON.parse(strFromU8(body)))
    }
  }
}
