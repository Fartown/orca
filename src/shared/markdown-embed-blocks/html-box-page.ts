import { NATIVE_CHAT_VISUAL_THEME_TOKENS } from '../native-chat/visuals/native-chat-visual-shell'

/** `auto` fits the box to the page; `viewport` shows one 16:9 screen that scrolls inside. */
export type HtmlBoxHeightMode = 'auto' | 'viewport'

export type HtmlBoxTraits = {
  heightMode: HtmlBoxHeightMode
  /** The page's own name for itself, for the frame's label and the full-window header. */
  title: string | null
  /** It asks for the app's colours by name, or has none of its own and reads as part of the document. */
  wearsTheme: boolean
  /** It has a sheet from elsewhere, which may ask for the app's colours unseen. */
  mayNameTheme: boolean
  /** Its dark look hangs on a class of the root element, which only the app can keep in step. */
  usesDarkClass: boolean
}

const THEME_TOKENS: ReadonlySet<string> = new Set(NATIVE_CHAT_VISUAL_THEME_TOKENS)
const SETS_DARK_CLASS = /darkMode|classList[^;\n]{0,80}\bdark\b/
const SETS_COLOUR = /color|background|fill|stroke/i
const MAY_DRAW_COLOUR = 'script, link, canvas, iframe, svg, [bgcolor], [color]'

/** The page a fence holds, parsed but not run. */
export function parseHtmlBoxPage(source: string): Document {
  return new DOMParser().parseFromString(source, 'text/html')
}

function metaContent(page: Document, name: string): string | null {
  return page.querySelector(`meta[name="${name}" i]`)?.getAttribute('content')?.trim() || null
}

function usesThemeVariables(css: string): boolean {
  const defined = new Set(Array.from(css.matchAll(/(--[\w-]+)\s*:/g), (match) => match[1]))
  for (const [, name] of css.matchAll(/var\(\s*(--[\w-]+)/g)) {
    if (THEME_TOKENS.has(name) && !defined.has(name)) {
      return true
    }
  }
  return false
}

export function readHtmlBoxTraits(page: Document): HtmlBoxTraits {
  const texts = Array.from(page.querySelectorAll('style, script'), (node) => node.textContent)
  const inline = Array.from(page.querySelectorAll('[style]'), (node) => node.getAttribute('style'))
  const written = [...texts, ...inline].join('\n')
  return {
    heightMode:
      metaContent(page, 'html-box-height-mode')?.toLowerCase() === 'viewport' ? 'viewport' : 'auto',
    title: page.title || metaContent(page, 'description'),
    wearsTheme:
      usesThemeVariables(written) ||
      (!SETS_COLOUR.test(written) && page.querySelector(MAY_DRAW_COLOUR) === null),
    mayNameTheme:
      /@import\b/i.test(written) || page.querySelector('link[rel~="stylesheet" i]') !== null,
    usesDarkClass: SETS_DARK_CLASS.test(written) || page.querySelector('[class*="dark:"]') !== null
  }
}
