import { readSvgIntrinsicSize, type SvgIntrinsicSize } from '../file-preview/svg-document'

export type MarkdownDiagramEmbedImage = { markup: string; size: SvgIntrinsicSize | null }

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const TEXT_NODE = 3
const COMMENT_NODE = 8

function strictSvgMarkup(source: string): string | null {
  const parsed = new DOMParser().parseFromString(source, 'image/svg+xml')
  const root = parsed.documentElement
  // Chromium reports a syntax error as a <parsererror> element inside the document.
  return root.namespaceURI === SVG_NAMESPACE &&
    root.localName === 'svg' &&
    parsed.getElementsByTagName('parsererror').length === 0
    ? source
    : null
}

/** Hand-written SVG often lacks `xmlns` or uses `&nbsp;`; an image document rejects both. */
function repairedSvgMarkup(source: string): string | null {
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
  return new XMLSerializer().serializeToString(svg)
}

/** The drawing a `svg` fence holds as image markup, or null when it is not one SVG document. */
export function readSvgEmbedImage(source: string): MarkdownDiagramEmbedImage | null {
  const text = source.trim()
  // A native mobile surface has no parser to check the markup with; it keeps the source.
  if (!text || typeof DOMParser === 'undefined') {
    return null
  }
  const markup = strictSvgMarkup(text) ?? repairedSvgMarkup(text)
  return markup ? { markup, size: readSvgIntrinsicSize(markup) } : null
}
