import { pinMermaidColors } from '../../../../shared/document-preview/mermaid-diagram'
import type { BoardSource } from '../paper-boards'
import { isDocumentDark } from '../use-document-dark-mode'
import {
  drawInto,
  DRAWING_STYLE,
  readBoardDrawing
} from '../../../../shared/markdown-embed-blocks/board/board-drawing'
import { boardPaper } from '../../../../shared/markdown-embed-blocks/board/board-paper'

/** What fits on one page of the exported document under a heading: a tall drawing is not cut in two. */
const PAGE_HEIGHT = 800

/** Colours can be read only from what is laid out. */
function whileLaidOut(root: SVGSVGElement, { size, mermaid }: BoardSource, read: () => void): void {
  const place = document.createElement('div')
  place.className = mermaid ? 'pele' : ''
  place.style.cssText = `position:fixed;left:-100000px;visibility:hidden;width:${size.width}px;height:${size.height}px`
  document.body.append(place)
  try {
    drawInto(place, root)
    read()
  } finally {
    place.remove()
  }
}

/** A whole drawing for white paper, in a tree of its own there too: its styles and ids stay in it. */
export function boardOnPaper(source: BoardSource): HTMLElement {
  const { markup, title, mermaid } = source
  const { width, height } = source.size
  const sheet = document.createElement('div')
  sheet.dataset.embedBlock = ''
  const root = readBoardDrawing(markup)
  if (!root) {
    return sheet
  }
  sheet.setAttribute('role', 'img')
  sheet.setAttribute('aria-label', title)
  const widest = Math.min(width, (PAGE_HEIGHT * width) / height)
  sheet.style.cssText = `display:block;width:min(100%,${widest}px);aspect-ratio:${width}/${height};margin:12px auto;break-inside:avoid`
  whileLaidOut(root, source, () => {
    if (!mermaid) {
      sheet.style.background = boardPaper(root, markup, false) ?? ''
    } else if (!isDocumentDark()) {
      // Left alone a diagram is drawn in light colours, which is what the dark theme's become.
      pinMermaidColors(root)
    }
  })
  if (!root.hasAttribute('viewBox')) {
    root.setAttribute('viewBox', `0 0 ${width} ${height}`)
  }
  const style = document.createElement('style')
  style.textContent = DRAWING_STYLE
  const shadow = document.createElement('template')
  shadow.setAttribute('shadowrootmode', 'open')
  shadow.content.append(style, root)
  sheet.append(shadow)
  return sheet
}
