import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { connectHtmlBox } from '../../../shared/markdown-embed-blocks/html-box-connection'
import {
  buildHtmlBoxDocument,
  htmlBoxTheme,
  type HtmlBoxSurface
} from '../../../shared/markdown-embed-blocks/html-box-document'
import {
  HTML_BOX_FRAME_NAME,
  type HtmlBoxGuestMessage,
  type HtmlBoxSnapshot
} from '../../../shared/markdown-embed-blocks/html-box-messages'
import {
  parseHtmlBoxPage,
  readHtmlBoxTraits,
  type HtmlBoxTraits
} from '../../../shared/markdown-embed-blocks/html-box-page'
import {
  htmlBoxStorageRoom,
  readHtmlBoxStorage
} from '../../../shared/markdown-embed-blocks/html-box-storage'
import { newNativeChatVisualChannel } from '../../../shared/native-chat/visuals/native-chat-visual-shell'
import type { NativeChatVisualTheme } from '../../../shared/native-chat/visuals/native-chat-visual-theme'
import { readHtmlBoxHeight, rememberHtmlBoxHeight } from './html-box-heights'
import { setPageGround } from './page-ground'
import { distanceFromWindow } from './window-distance'
import { writeHtmlBoxFrame } from './html-box-frame-page'
import { isRushedPast, isScrolledPast, onceReaderLets } from './reader-rush'

/** How long a page that is busy starting up stays behind the spinner. */
const SHOW_ANYWAY_MS = 1_500

export type HtmlBoxRunState = {
  /** `answered`: what a form of the page was sent to is in the frame. `left`: nobody knows what is. */
  phase: 'loading' | 'shown' | 'answered' | 'left'
  /** As tall as the page asks to be; null while it is shown as one 16:9 screen. */
  height: number | null
}

/** The block a page is shown in at the moment. */
export type HtmlBoxHolder = {
  onEscape: () => void
  onPointer: (over: boolean) => void
  onGesture?: (message: HtmlBoxGuestMessage & { kind: 'gesture' }) => void
  /** The page was given up to make room for others. */
  onDropped: () => void
}

/** One run of an html-box page. It belongs to no component, so it outlives the block that shows it. */
export type HtmlBoxRun = {
  readonly source: string
  readonly traits: HtmlBoxTraits
  readonly frame: HTMLIFrameElement
  holder: HtmlBoxHolder | null
  /** The reader has done something in it that starting over would lose. */
  touched: boolean
  resting: boolean
  state: () => HtmlBoxRunState
  subscribe: (listener: () => void) => () => void
  wear: (theme: NativeChatVisualTheme) => void
  /** The frame fills the window instead of its place in the document. */
  fill: (on: boolean) => void
  rest: (on: boolean) => void
  /** Lets the reader write on in it where they were. */
  refocus: () => void
  /**
   * The page as it stands, without scripts and in the colours of `theme`; null when it cannot say.
   * One that has only just started is given time to draw itself in.
   */
  snapshot: (theme: NativeChatVisualTheme, fresh?: boolean) => Promise<HtmlBoxSnapshot | null>
  close: () => void
}

function createFrame(): HTMLIFrameElement {
  const frame = document.createElement('iframe')
  frame.name = HTML_BOX_FRAME_NAME
  // Never allow-same-origin: without an origin of its own the page cannot reach the app's.
  frame.setAttribute(
    'sandbox',
    'allow-scripts allow-forms allow-downloads allow-popups allow-popups-to-escape-sandbox allow-pointer-lock'
  )
  frame.allow = 'fullscreen *; autoplay *; encrypted-media *; picture-in-picture *'
  frame.referrerPolicy = 'no-referrer'
  frame.className = 'absolute inset-0 block size-full border-0 invisible'
  return frame
}

/** With `isReplacement` nothing is shown of it before all of it is there: the reader still sees the page before it. */
export function startHtmlBoxRun(
  source: string,
  theme: NativeChatVisualTheme,
  surface: HtmlBoxSurface,
  isReplacement = false
): HtmlBoxRun {
  const page = parseHtmlBoxPage(source)
  const traits = readHtmlBoxTraits(page)
  const frame = createFrame()
  const channel = newNativeChatVisualChannel()
  const listeners = new Set<() => void>()
  let state: HtmlBoxRunState = { phase: 'loading', height: readHtmlBoxHeight(source) }
  let filling = false
  let posted = false
  let isWhole = false
  let { height } = state
  let showing: number | undefined
  let stopWaiting = (): void => undefined

  const update = (change: Partial<HtmlBoxRunState>): void => {
    const next = { ...state, ...change }
    if (next.phase !== state.phase || next.height !== state.height) {
      state = next
      frame.classList.toggle('invisible', state.phase === 'loading' || state.phase === 'left')
      listeners.forEach((listener) => listener())
    }
  }
  const stopShowing = (): void => {
    window.clearTimeout(showing)
    stopWaiting()
  }
  const show = (change: Partial<HtmlBoxRunState> = {}): void =>
    update(isWhole || !isReplacement ? { ...change, phase: 'shown' } : change)
  const showWhenReaderLets = (): void => {
    // What the reader waits for comes at once; what they already see grows when they stand still.
    const isInTheWay = state.phase === 'loading' ? isRushedPast : isScrolledPast
    stopWaiting()
    stopWaiting = onceReaderLets(
      () => distanceFromWindow(frame) > 0 || !isInTheWay(frame),
      () => show({ height })
    )
  }
  const onPageMessage = (message: HtmlBoxGuestMessage): void => {
    if (message.kind === 'ready') {
      window.clearTimeout(showing)
      showing = window.setTimeout(() => show(), SHOW_ANYWAY_MS)
      return
    }
    if (message.kind === 'loaded') {
      isWhole = true
    } else if (message.kind === 'height' && !filling) {
      height = message.height
      rememberHtmlBoxHeight(source, height)
    }
    // Full screen has a height of its own; the document's waits for the page's return.
    if (filling || traits.heightMode === 'viewport') {
      show()
    } else {
      showWhenReaderLets()
    }
  }
  const onMessage = (message: HtmlBoxGuestMessage): void => {
    if (message.kind === 'ready' || message.kind === 'posted') {
      setPageGround(frame, null)
    }
    if (message.kind === 'ready' || message.kind === 'loaded' || message.kind === 'height') {
      // The answer to a form is there to stay, whatever the page before it still had to say.
      if (state.phase !== 'answered') {
        onPageMessage(message)
      }
    } else if (message.kind === 'posted') {
      posted = true
    } else if (message.kind === 'ground') {
      setPageGround(frame, message.css)
    } else if (message.kind === 'open-link') {
      openAppHttpLink(message.url)
    } else if (message.kind === 'touched') {
      run.touched = true
    } else if (message.kind === 'escape') {
      run.holder?.onEscape()
    } else if (message.kind === 'pointer') {
      run.holder?.onPointer(message.over)
    } else if (message.kind === 'gesture') {
      run.holder?.onGesture?.(message)
    }
  }
  const link = connectHtmlBox(frame, channel, {
    onMessage,
    onLeft: () => {
      stopShowing()
      link.close()
      setPageGround(frame, null)
      update({ phase: 'left' })
      // Another site is not to go on unseen behind the words that say it took the page's place.
      frame.src = 'about:blank'
    }
  })
  frame.addEventListener('load', () => {
    if (state.phase === 'left') {
      return
    }
    if (posted) {
      stopShowing()
      update({ phase: 'answered' })
    } else {
      link.loaded()
    }
  })

  const wearFrame = ({ colorScheme }: NativeChatVisualTheme): void => {
    // The page prefers the same scheme then, and one that knows only light gets white behind it.
    frame.style.colorScheme = colorScheme
  }
  wearFrame(theme)
  const stopWriting = writeHtmlBoxFrame(
    frame,
    buildHtmlBoxDocument({
      page,
      traits,
      channel,
      theme,
      storage: readHtmlBoxStorage(),
      storageRoom: htmlBoxStorageRoom(),
      surface
    })
  )

  const run: HtmlBoxRun = {
    source,
    traits,
    frame,
    holder: null,
    touched: false,
    resting: false,
    state: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    wear(next) {
      wearFrame(next)
      link.post({ kind: 'theme', ...htmlBoxTheme(traits, next) })
    },
    fill(on) {
      if (on !== filling) {
        filling = on
        link.post({ kind: 'filling', on })
      }
    },
    rest(on) {
      if (on !== run.resting) {
        run.resting = on
        link.post({ kind: 'rest', on })
      }
    },
    refocus() {
      // It may still pass for the element in focus, which would leave it at that.
      frame.blur()
      frame.focus({ preventScroll: true })
      link.post({ kind: 'refocus' })
    },
    snapshot: (next, fresh = false) => link.snapshot(htmlBoxTheme(traits, next).css, fresh),
    close() {
      stopShowing()
      stopWriting()
      link.close()
      listeners.clear()
      frame.remove()
    }
  }
  return run
}
