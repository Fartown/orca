import type { BoardNodeTexts } from './board-node-texts'

/** The ids Feishu gives whiteboard nodes, which its SVG export keeps on each node's group. */
const NODE_ID = /^[a-z]+\d+:\d+$/i
const SHAPES = 'rect, circle, ellipse, path, polygon, polyline, line, image, use'
const TEXTS = 'text, foreignObject'
/** What covers this much of the drawing both ways is the board it is on, not something on it. */
const BACKDROP_SHARE = 0.9

const isNode = (element: Element): boolean => element.localName === 'g' && NODE_ID.test(element.id)

const hasNodes = (root: SVGSVGElement): boolean =>
  Array.from(root.querySelectorAll('g[id]')).some(isNode)

function isBackdrop(element: Element, root: SVGSVGElement): boolean {
  const board = root.getBoundingClientRect()
  const box = element.getBoundingClientRect()
  return box.width >= board.width * BACKDROP_SHARE && box.height >= board.height * BACKDROP_SHARE
}

/** The next thing outwards that reads as one: a whiteboard node, or a group with a shape of its own. */
function enclosing(from: Element, root: SVGSVGElement): SVGGraphicsElement | null {
  const readsAsOne = hasNodes(root)
    ? isNode
    : (group: Element): boolean =>
        group.localName === 'g' && Array.from(group.children).some((child) => child.matches(SHAPES))
  let group: Element | null = from.parentElement
  while (group && group !== root && !readsAsOne(group)) {
    group = group.parentElement
  }
  return group instanceof SVGGraphicsElement && group !== root && !isBackdrop(group, root)
    ? group
    : null
}

/** What a click on `target` picks; null on the board itself. */
export function boardElementAt(target: Element, root: SVGSVGElement): SVGGraphicsElement | null {
  const drawn = target.closest(`${SHAPES}, ${TEXTS}`)
  if (!(drawn instanceof SVGGraphicsElement) || !root.contains(drawn) || isBackdrop(drawn, root)) {
    return null
  }
  return enclosing(drawn, root) ?? drawn
}

/** The group a picked element is part of. */
export function boardGroupAround(
  element: SVGGraphicsElement,
  root: SVGSVGElement
): SVGGraphicsElement | null {
  return enclosing(element, root)
}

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

function textLines(element: Element): string[] {
  const lines =
    element.localName === 'text'
      ? svgTextLines(element)
      : Array.from(element.children, (child) =>
          child instanceof HTMLElement ? child.innerText : (child.textContent ?? '')
        )
  return lines.map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean)
}

const textsIn = (element: Element): Element[] =>
  element.matches(TEXTS) ? [element] : Array.from(element.querySelectorAll(TEXTS))

/** In a drawing without groups, the words on a card are only drawn over it. */
function textsOver(element: Element, root: SVGSVGElement): Element[] {
  const box = element.getBoundingClientRect()
  return textsIn(root).filter((text) => {
    const { left, right, top, bottom } = text.getBoundingClientRect()
    const x = (left + right) / 2
    const y = (top + bottom) / 2
    return (
      Boolean(element.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      x > box.left &&
      x < box.right &&
      y > box.top &&
      y < box.bottom
    )
  })
}

/** What an element says: in the whiteboard's own words where the drawing carries them. */
export function boardElementText(
  element: SVGGraphicsElement,
  root: SVGSVGElement,
  nodeTexts: BoardNodeTexts
): string {
  const written = [element, ...element.querySelectorAll('g[id]')].flatMap(
    ({ id }) => nodeTexts.get(id) ?? []
  )
  if (written.length > 0) {
    return written.join('\n')
  }
  const own = textsIn(element)
  return (own.length > 0 ? own : textsOver(element, root)).flatMap(textLines).join('\n')
}
