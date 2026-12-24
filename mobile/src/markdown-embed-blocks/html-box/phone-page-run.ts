import { newNativeChatVisualChannel } from '../../../../src/shared/native-chat/visuals/native-chat-visual-shell'
import { connectHtmlBox } from '../../../../src/shared/markdown-embed-blocks/html-box-connection'
import {
  buildHtmlBoxDocument,
  htmlBoxTheme
} from '../../../../src/shared/markdown-embed-blocks/html-box-document'
import type { HtmlBoxTraits } from '../../../../src/shared/markdown-embed-blocks/html-box-page'
import {
  MOBILE_NATIVE_CHAT_VISUAL_FRAME_PATH,
  mobileNativeChatVisualDocumentMessage
} from '../../session/native-chat/visual/mobile-native-chat-visual-frame-contract'
import { mobileNativeChatVisualTheme } from '../../session/native-chat/visual/mobile-native-chat-visual-theme'
import type { MobileColorScheme } from '../../theme/mobile-theme'
import { phoneGuestScript, type PhoneGuestSettings } from './guest/phone-guest'
import { openKeepingOnPhone } from './kept-on-phone'
import type { PageFile, PageFiles } from './page-files'
import { withStartingFiles } from './page-start'

/** A page sent elsewhere shows nothing; one that starts over speaks again well before this. */
const LEFT_MS = 1_500
const SILENT_MS = 15_000

/** What a page asked for that its frame does not do. */
export type PageLack = 'post' | 'media' | 'said' | 'confirm' | 'prompt' | 'other'
const LACKS: ReadonlySet<unknown> = new Set(['post', 'media', 'said', 'confirm', 'prompt', 'other'])
const isLack = (name: unknown): name is PageLack => LACKS.has(name)

export type MadeFile = { name: string; type: string; body: ArrayBuffer }

export type PhonePageEvent =
  | { kind: 'height'; height: number }
  /** There is something to see. */
  | { kind: 'shown' }
  | { kind: 'link'; url: string }
  | { kind: 'lack'; lack: PageLack; text: string }
  | { kind: 'file'; file: MadeFile }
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
  close: () => void
}

type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null

function readHeaders(value: unknown): Record<string, string> {
  const entries = Object.entries(isFields(value) ? value : {})
  return Object.fromEntries(entries.map(([name, text]) => [name, String(text)]))
}

/** Starts a page inside `holder`; null when it was no longer wanted by the time it could start. */
export async function startPhonePage(args: {
  holder: HTMLElement
  page: Document
  traits: HtmlBoxTraits
  title: string
  files: PageFiles
  scheme: MobileColorScheme
  words: PhoneGuestSettings['words']
  onEvent: (event: PhonePageEvent) => void
  signal: AbortSignal
}): Promise<PhonePageRun | null> {
  const { holder, traits, title, files, scheme, words, onEvent, signal } = args
  const [page, { storage, keeping }] = await Promise.all([
    withStartingFiles(args.page, files),
    openKeepingOnPhone()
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
    storage,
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
  frame.style.cssText = 'display:block;border:0;width:100%;height:100%;background:transparent'
  frame.src = MOBILE_NATIVE_CHAT_VISUAL_FRAME_PATH

  let ending: ReturnType<typeof setTimeout> | undefined
  const endAfter = (wait: number, why: 'left' | 'silent'): void => {
    clearTimeout(ending)
    ending = setTimeout(() => onEvent({ kind: 'ended', why }), wait)
  }
  const bring = async ({ as, url, headers }: Fields): Promise<PageFile> => {
    const address = String(url)
    return as === 'style'
      ? files.style(address)
      : as === 'data'
        ? files.ask(address, readHeaders(headers))
        : files.file(address)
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
    } else if (what === 'fill') {
      onEvent({ kind: 'fill', on: on === true })
    } else if (what === 'reveal' && typeof body.top === 'number') {
      onEvent({ kind: 'reveal', top: body.top, bottom: Number(body.bottom), at: String(body.at) })
    } else if (what === 'leaving') {
      endAfter(LEFT_MS, 'left')
    }
  }
  // Said again to a page that starts over, or was not listening yet.
  const now = { scheme, resting: false, filling: false }
  const tellScheme = (): void => {
    const { css, dark } = htmlBoxTheme(traits, mobileNativeChatVisualTheme(now.scheme))
    connection.post({ kind: 'extra', body: { what: 'scheme', scheme: now.scheme } })
    connection.post({ kind: 'theme', css, dark })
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
  const connection = connectHtmlBox(
    frame,
    channel,
    {
      onMessage(message) {
        switch (message.kind) {
          case 'ready':
            clearTimeout(ending)
            tellAll()
            break
          case 'height':
            onEvent({ kind: 'height', height: message.height })
            onEvent({ kind: 'shown' })
            break
          case 'loaded':
            onEvent({ kind: 'shown' })
            break
          case 'open-link':
            onEvent({ kind: 'link', url: message.url })
            break
          case 'touched':
            onEvent({ kind: 'touched' })
            break
          case 'gesture':
            onEvent({ kind: 'finger' })
            break
          case 'extra':
            if (isFields(message.body)) {
              hear(message.body)
            }
            break
          default:
        }
      },
      onLeft: () => onEvent({ kind: 'ended', why: 'left' })
    },
    keeping
  )
  frame.addEventListener('load', () => {
    frame.contentWindow?.postMessage(mobileNativeChatVisualDocumentMessage(html, title), '*')
  })
  endAfter(SILENT_MS, 'silent')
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
    },
    close() {
      clearTimeout(ending)
      connection.close()
      frame.remove()
    }
  }
}
