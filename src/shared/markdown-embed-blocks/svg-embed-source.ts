import { readSvgIntrinsicSize, type SvgIntrinsicSize } from '../file-preview/svg-document'

export type MarkdownDiagramEmbedImage = { markup: string; size: SvgIntrinsicSize }

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
/** What a browser gives an image that declares no size of its own. */
const UNSIZED: SvgIntrinsicSize = { width: 300, height: 150 }
const TEXT_NODE = 3
const COMMENT_NODE = 8

function strictSvgRoot(source: string): Element | null {
  const parsed = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = parsed.documentElement
  // Chromium reports a syntax error as a <parsererror> element inside the document.
  return root.namespaceURI === SVG_NAMESPACE &&
    root.localName === 'svg' &&
    parsed.getElementsByTagName('parsererror').length === 0
    ? root
    : null
}

/** Hand-written SVG often lacks `xmlns` or uses `&nbsp;`; an image document rejects both. */
function repairedSvgRoot(source: string): Element | null {
  const { body } = new DOMParser().parseFromString(source, 'text/html')
  const svg = body.firstElementChild
  if (svg?.localName !== 'svg' || svg.namespaceURI !== SVG_NAMESPACE) {
    return null
  }
  // Anything drawn beside the root means the fence holds a page fragment, not one drawing.
  for (const node of body.childNodes) {
    const blank = node.nodeType === TEXT_NODE && !node.textContent?.trim()
    if (node !== svg && !blank && node.nodeType !== COMMENT_NODE) {
      return null
    }
  }
  return svg
}

/** The root element of SVG source, and whether the source is well formed as it was written. */
export function parseSvgSource(source: string): { root: Element; wellFormed: boolean } | null {
  const text = source.trim()
  // A native mobile surface has no parser to check the markup with; it keeps the source.
  if (!text || typeof DOMParser === 'undefined') {
    return null
  }
  const strict = strictSvgRoot(text)
  const root = strict ?? repairedSvgRoot(text)
  return root && { root, wellFormed: root === strict }
}

/** The size SVG markup is shown at when nothing else sets one. */
export const drawnSvgSize = (markup: string): SvgIntrinsicSize =>
  readSvgIntrinsicSize(markup) ?? UNSIZED

/** The drawing a `svg` fence holds as image markup, or null when it is not one SVG document. */
export function readSvgEmbedImage(source: string): MarkdownDiagramEmbedImage | null {
  const parsed = parseSvgSource(source)
  if (!parsed) {
    return null
  }
  const markup = parsed.wellFormed
    ? source.trim()
    : new XMLSerializer().serializeToString(parsed.root)
  return { markup, size: drawnSvgSize(markup) }
}
