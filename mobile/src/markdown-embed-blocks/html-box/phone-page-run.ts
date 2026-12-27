import { newNativeChatVisualChannel } from '../../../../src/shared/native-chat/visuals/native-chat-visual-shell'
import { connectHtmlBox } from '../../../../src/shared/markdown-embed-blocks/html-box-connection'
import {
  buildHtmlBoxDocument,
  htmlBoxTheme
} from '../../../../src/shared/markdown-embed-blocks/html-box-document'
import {
  MOBILE_NATIVE_CHAT_VISUAL_FRAME_PATH,
  mobileNativeChatVisualDocumentMessage
} from '../../session/native-chat/visual/mobile-native-chat-visual-frame-contract'
import { mobileNativeChatVisualTheme } from '../../session/native-chat/visual/mobile-native-chat-visual-theme'
import type { MobileColorScheme } from '../../theme/mobile-theme'
import { phoneGuestScript, type PhoneGuestSettings } from './guest/phone-guest'
import { openKeepingOnPhone } from './kept-on-phone'
import type { PageToRun } from './page-answer'
import type { PageFile } from './page-file-reads'
import { PAGE_REQUEST_METHODS, pageFilesFrom, type PageRequest } from './page-files'
import type { PageMedia } from './page-media'
import { withStartingFiles } from './page-start'
import type { PageContact } from './use-page-contact'

const SILENT_MS = 15_000

/** What a page asked for that its frame does not do. */
export type PageLack = 'silence' | 'sound' | 'codec' | 'said' | 'confirm' | 'prompt' | 'other'
const LACKS: ReadonlySet<unknown> = new Set([
  'silence',
  'sound',
  'codec',
  'said',
  'confirm',
  'prompt',
  'other'
])
const isLack = (name: unknown): name is PageLack => LACKS.has(name)

export type MadeFile = { name: string; type: string; body: ArrayBuffer }

export type PhonePageEvent =
  | { kind: 'height'; height: number }
  /** There is something to see. */
  | { kind: 'shown' }
  | { kind: 'link'; url: string }
  | { kind: 'lack'; lack: PageLack; text: string }
  | { kind: 'file'; file: MadeFile }
  /** The page posts a form, and what the site answers is to be shown in its place. */
  | { kind: 'post'; request: PageRequest }
  | { kind: 'play'; media: PageMedia }
  /** The page wants the whole screen, or is done with it. */
  | { kind: 'fill'; on: boolean }
  /** The reader did something in the page. */
  | { kind: 'touched' }
  /** A finger moved over the page, where the document around it cannot see it. */
  | { kind: 'finger' }
  /** A place in the page, in pixels from its top, is to be scrolled to. */
  | { kind: 'reveal'; top: number; bottom: number; at: string }
  | { kind: 'ended'; why: 'left' | 'silent' }

export type PhonePageRun = {
  wear: (scheme: MobileColorScheme) => void
  rest: (on: boolean) => void
  fill: (on: boolean) => void
}

type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null

function readHeaders(value: unknown): Record<string, string> {
  const entries = Object.entries(isFields(value) ? value : {})
  return Object.fromEntries(entries.map(([name, text]) => [name, String(text)]))
}

const readRequest = ({ url, method, headers, body }: Fields): PageRequest => ({
  url: String(url),
  method: PAGE_REQUEST_METHODS.find((each) => each === method) ?? 'POST',
  headers: readHeaders(headers),
  body: body instanceof ArrayBuffer ? body : new ArrayBuffer(0)
})

/**
 * Starts a page inside `holder`, to run until `signal` ends it; null when that was before it could
 * start. With `isReplacement` nothing is shown of it before all of it is there: the reader still
 * sees the page before it.
 */
export async function startPhonePage(args: {
  holder: HTMLElement
  isReplacement: boolean
  run: PageToRun
  title: string
  contact: PageContact
  scheme: MobileColorScheme
  words: PhoneGuestSettings['words']
  onEvent: (event: PhonePageEvent) => void
  signal: AbortSignal
}): Promise<PhonePageRun | null> {
  const { holder, isReplacement, title, contact, scheme, words, onEvent, signal } = args
  const { traits, isAnswer } = args.run
  const files = pageFilesFrom(contact, signal)
  const [page, { storage, keeping }] = await Promise.all([
    withStartingFiles(args.run.page, files),
    openKeepingOnPhone(isAnswer)
  ])
  if (signal.aborted) {
    return null
  }
  const channel = newNativeChatVisualChannel()
  const html = buildHtmlBoxDocument({
    page,
    traits,
    channel,
    theme: mobileNativeChatVisualTheme(scheme),
    storage: storage(),
    surface: {
      relayed: true,
      formsBlocked: true,
      gestures: true,
      extra: phoneGuestScript({ scheme, words })
    }
  })

  const frame = document.createElement('iframe')
  frame.title = title
  frame.referrerPolicy = 'no-referrer'
  // Never allow-same-origin: the page runs apart from the app.
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.style.cssText =
    'position:absolute;inset:0;border:0;width:100%;height:100%;background:transparent'
  let isSeen = !isReplacement
  frame.style.visibility = isSeen ? '' : 'hidden'
  frame.src = MOBILE_NATIVE_CHAT_VISUAL_FRAME_PATH

  const bring = async (wanted: Fields): Promise<PageFile> => {
    const address = String(wanted.url)
    switch (wanted.as) {
      case 'style':
        return files.style(address)
      case 'data':
        return files.ask(
          address,
          readHeaders(wanted.headers),
          wanted.method === 'HEAD' ? 'HEAD' : 'GET'
        )
      case 'send':
        return files.send(readRequest(wanted))
      default:
        return files.file(address)
    }
  }
  const hear = (body: Fields): void => {
    const { what, id, name, text, type, on } = body
    if (what === 'fetch') {
      const reply = (answer: PageFile | null): void =>
        connection.post({ kind: 'extra', body: { what: 'fetched', id, answer } })
      bring(body).then(reply, () => reply(null))
    } else if (what === 'lack' && isLack(name)) {
      onEvent({ kind: 'lack', lack: name, text: String(text) })
    } else if (what === 'file' && body.body instanceof ArrayBuffer) {
      onEvent({
        kind: 'file',
        file: { name: String(name), type: String(type), body: body.body }
      })
    } else if (what === 'post') {
      onEvent({ kind: 'post', request: readRequest(body) })
    } else if (what === 'play') {
      onEvent({
        kind: 'play',
        media: {
          kind: body.media === 'video' ? 'video' : 'audio',
          name: String(name),
          url: typeof body.url === 'string' ? body.url : null,
          file: body.body instanceof ArrayBuffer ? { type: String(type), body: body.body } : null
        }
      })
    } else if (what === 'ground') {
      frame.style.background = body.white === true ? '#fff' : 'transparent'
    } else if (what === 'fill') {
      onEvent({ kind: 'fill', on: on === true })
    } else if (what === 'reveal' && typeof body.top === 'number') {
      onEvent({ kind: 'reveal', top: body.top, bottom: Number(body.bottom), at: String(body.at) })
    }
  }
  // Said again to a page that starts over, or was not listening yet.
  const now = { scheme, resting: false, filling: false }
  const tellScheme = (): void => {
    const { css, dark } = htmlBoxTheme(traits, mobileNativeChatVisualTheme(now.scheme))
    connection.post({ kind: 'theme', css, dark })
    connection.post({ kind: 'extra', body: { what: 'scheme', scheme: now.scheme } })
  }
  const tellRest = (): void => connection.post({ kind: 'rest', on: now.resting })
  const tellFill = (): void => connection.post({ kind: 'filling', on: now.filling })
  const tellAll = (): void => {
    if (now.scheme !== scheme) {
      tellScheme()
    }
    tellRest()
    tellFill()
  }
  let height: number | null = null
  const show = (): void => {
    if (height !== null) {
      onEvent({ kind: 'height', height })
    }
    isSeen = true
    frame.style.visibility = ''
    onEvent({ kind: 'shown' })
  }
  const connection = connectHtmlBox(
    frame,
    channel,
    {
      onMessage(message) {
        if (message.kind === 'ready') {
          clearTimeout(starting)
          tellAll()
        } else if (message.kind === 'height') {
          height = message.height
          if (isSeen) {
            show()
          }
        } else if (message.kind === 'loaded') {
          show()
        } else if (message.kind === 'open-link') {
          onEvent({ kind: 'link', url: message.url })
        } else if (message.kind === 'touched') {
          onEvent({ kind: 'touched' })
        } else if (message.kind === 'gesture') {
          onEvent({ kind: 'finger' })
        } else if (message.kind === 'extra' && isFields(message.body)) {
          hear(message.body)
        }
      },
      onLeft: () => onEvent({ kind: 'ended', why: 'left' })
    },
    keeping
  )
  frame.addEventListener('load', () => {
    frame.contentWindow?.postMessage(mobileNativeChatVisualDocumentMessage(html, title), '*')
  })
  const starting = setTimeout(() => onEvent({ kind: 'ended', why: 'silent' }), SILENT_MS)
  signal.addEventListener('abort', () => {
    clearTimeout(starting)
    connection.close()
    frame.remove()
  })
  holder.append(frame)

  return {
    wear(next) {
      now.scheme = next
      tellScheme()
    },
    rest(on) {
      now.resting = on
      tellRest()
    },
    fill(on) {
      now.filling = on
      tellFill()
    }
  }
}
