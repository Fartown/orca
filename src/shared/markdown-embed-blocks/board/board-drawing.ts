import { parseSvgSource } from '../svg-embed-source'
import { SECTION_TITLE_STYLE } from './board-titles'

/** These run, load a page of their own, or hold a whiteboard's data; none of them draws. */
const LEFT_OUT = 'script, iframe, object, embed, metadata'
const ADDRESS_ATTRIBUTE = /^(?:xlink:)?href$|^(?:src|action|formaction|from|to|by|values)$/i
const RUNS = /(?:^|;)(?:javascript|vbscript|data:text\/html)/i

/** A drawing's markup as elements to put in the page, without anything that could run there. */
export function readBoardDrawing(markup: string): SVGSVGElement | null {
  const root = parseSvgSource(markup)?.root
  if (!(root instanceof SVGSVGElement)) {
    return null
  }
  for (const element of root.querySelectorAll(LEFT_OUT)) {
    element.remove()
  }
  for (const element of [root, ...root.querySelectorAll('*')]) {
    for (const { name, value } of Array.from(element.attributes)) {
      // Browsers drop blanks and control characters inside a scheme, so they hide nothing here.
      const address = ADDRESS_ATTRIBUTE.test(name) ? value.replace(/[\s\p{Cc}]/gu, '') : ''
      if (/^on/i.test(name) || RUNS.test(address)) {
        element.removeAttribute(name)
      }
    }
  }
  return root
}

// Precise text is laid out once, whatever the scale. Chromium misplaces any other when the scale changes before its first paint.
export const DRAWING_STYLE = `:host{all:initial;cursor:inherit}:host>svg{display:block;width:100%;height:100%}@media print{:host([data-board-layer])>svg{width:100%!important;height:100%!important;max-width:none!important}}text,text *{text-rendering:geometricPrecision!important}a{cursor:pointer}${SECTION_TITLE_STYLE}`

/** The styles and ids of a drawing stay its own: it is drawn in a shadow tree. */
export function drawInto(layer: HTMLElement, root: SVGSVGElement): void {
  const shadow = layer.shadowRoot ?? layer.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = DRAWING_STYLE
  shadow.replaceChildren(style, root)
}
