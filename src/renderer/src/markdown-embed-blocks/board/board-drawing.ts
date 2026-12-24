import { parseSvgSource } from '../../../../shared/markdown-embed-blocks/svg-embed-source'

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
