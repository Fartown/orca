import {
  nativeChatVisualThemeCss,
  type NativeChatVisualTheme
} from '../native-chat/visuals/native-chat-visual-theme'
import { HTML_BOX_GUEST_SCRIPT } from './html-box-guest-script'
import {
  HTML_BOX_MAX_HEIGHT,
  HTML_BOX_STORAGE_LIMIT,
  HTML_BOX_STORAGE_PREFIX,
  type HtmlBoxStorage
} from './html-box-messages'
import type { HtmlBoxTraits } from './html-box-page'

/** Where the page is shown, and so what its frame may do for itself. */
export type HtmlBoxSurface = {
  /** The page sits one frame deeper than usual, inside a document that passes messages on. */
  relayed?: boolean
  /** Its frame may not submit forms, so the page is told about a submit another way. */
  formsBlocked?: boolean
  /** The surface follows the reader's scrolling, which it cannot see over a frame. */
  gestures?: boolean
  /** A script of the surface's own for what else its frame lacks. */
  extra?: string
}

/** What the app adds to the colours of a page; most follow the theme by themselves, or never do. */
export function htmlBoxTheme(
  { wearsTheme, mayNameTheme, usesDarkClass }: HtmlBoxTraits,
  theme: NativeChatVisualTheme
): { css: string; dark: boolean } {
  // A page that never asks for the colours stays as light as it was written.
  const looks = wearsTheme ? ':where(html){color:var(--foreground)}' : ':root{color-scheme:normal}'
  return {
    // In the lowest layer, so what the page itself says of these names stands.
    css:
      wearsTheme || mayNameTheme
        ? `@layer orca-theme{${nativeChatVisualThemeCss(theme)}${looks}}`
        : '',
    dark: (wearsTheme || usesDarkClass) && theme.colorScheme === 'dark'
  }
}

/** An address of the page's own that leads nowhere: a relative one must not reach the app's files. */
const BASE = '<base href="about:srcdoc">'
/** The first tag inside `<html>`, whose own attributes may hold any text. */
const HEAD_START = /^<html(?:\s[^\s"=]+(?:="[^"]*")?)*><head(?:\s[^\s"=]+(?:="[^"]*")?)*>/

function element(page: Document, name: string, text: string, id?: string): HTMLElement {
  const node = page.createElement(name)
  node.textContent = text
  if (id) {
    node.id = id
  }
  return node
}

/** The page ready to run in its frame: the app's script and colours first, then the page as written. */
export function buildHtmlBoxDocument(args: {
  page: Document
  traits: HtmlBoxTraits
  channel: string
  theme: NativeChatVisualTheme
  storage: HtmlBoxStorage
  /** Characters all pages may keep between them on this device. */
  storageRoom?: number
  surface: HtmlBoxSurface
}): string {
  const { traits, channel, storage, storageRoom = HTML_BOX_STORAGE_LIMIT } = args
  const { extra = '', ...surface } = args.surface
  const page = args.page.cloneNode(true)
  if (!(page instanceof Document)) {
    return ''
  }
  const theme = htmlBoxTheme(traits, args.theme)
  const config = JSON.stringify({
    channel,
    storage,
    storageRoom,
    storageLimit: HTML_BOX_STORAGE_LIMIT,
    storageKeyCost: HTML_BOX_STORAGE_PREFIX.length,
    maxHeight: HTML_BOX_MAX_HEIGHT,
    fitted: traits.heightMode === 'auto',
    dark: theme.dark,
    ...surface
  }).replaceAll('<', '\\u003c')
  const head: Node[] = [
    element(
      page,
      'style',
      // Without its ground a dark page would be light letters on white paper.
      ':where(html){font-family:system-ui,sans-serif;-webkit-print-color-adjust:exact;print-color-adjust:exact}iframe[data-orca-waiting]{visibility:hidden!important}'
    ),
    element(page, 'style', theme.css, 'orca-html-box-theme'),
    // Written last, so a page's text cannot be taken for the placeholder it replaces.
    element(
      page,
      'script',
      HTML_BOX_GUEST_SCRIPT.replace('__EXTRA__', () => extra).replace('__CONFIG__', () => config)
    )
  ]
  page.head.prepend(...head)
  const hasBase = page.querySelector('base') !== null
  const markup = page.documentElement.outerHTML
  // Written as text: a parsed document answers to the policy of the one that made it, which may
  // refuse any base address.
  return `<!doctype html>${hasBase ? markup : markup.replace(HEAD_START, `$&${BASE}`)}`
}
