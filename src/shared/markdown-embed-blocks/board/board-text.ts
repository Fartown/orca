import { SECTION_TITLE } from './board-titles'

export const TEXTS = 'text, foreignObject'
/** What only other elements show, wherever they use it. */
export const NOT_DRAWN_HERE = 'defs, symbol, marker, clipPath, mask, pattern'

/** The lines of a `text`: a run placed at a height of its own starts another one. */
function svgTextLines(text: Element): string[] {
  const lines = ['']
  const read = (parent: Node): void => {
    for (const node of parent.childNodes) {
      if (node instanceof Element) {
        const startsLine =
          node.hasAttribute('y') || Number.parseFloat(node.getAttribute('dy') ?? '')
        if (startsLine && lines.at(-1)?.trim()) {
          lines.push('')
        }
        read(node)
      } else {
        lines[lines.length - 1] += node.textContent ?? ''
      }
    }
  }
  read(text)
  return lines
}

/** The words drawn in an element, line by line. */
export function drawnLines(element: Element): string[] {
  const title = element.getAttribute(SECTION_TITLE)
  if (title) {
    return [title]
  }
  const texts = element.matches(TEXTS) ? [element] : Array.from(element.querySelectorAll(TEXTS))
  return texts
    .flatMap((text) =>
      text.localName === 'text'
        ? svgTextLines(text)
        : Array.from(text.children, (child) =>
            child instanceof HTMLElement ? child.innerText : (child.textContent ?? '')
          )
    )
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}
