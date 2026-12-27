import { pinMermaidColors } from '../../document-preview/mermaid-diagram'
import type { PanZoomSize } from '../../document-preview/pan-zoom-view'
import { asWritten } from './board-titles'

const SHARED_DEFINITIONS =
  'defs, style, symbol, marker, linearGradient, radialGradient, pattern, filter, clipPath, mask'
/** Room for the outline and shadow that an element's own box leaves out. */
const ELEMENT_MARGIN = 12

/** A drawing to use away from the page. */
export type BoardPicture = { drawing: Element; size: PanZoomSize }

function copyOf(element: Element, deep: boolean): Element {
  const copy = element.cloneNode(deep)
  if (!(copy instanceof Element)) {
    throw new Error('A drawing holds only elements')
  }
  // What marks the words that are looked for is not of the drawing.
  copy.querySelectorAll('[data-found]').forEach((mark) => mark.remove())
  return copy
}

export const drawingMarkup = (drawing: Element): string =>
  new XMLSerializer().serializeToString(drawing)

/** The whole drawing to use away from the page, which a Mermaid diagram takes its colours from. */
export function standaloneDrawing(root: SVGSVGElement): Element {
  const copy = asWritten(root, () => copyOf(root, true))
  if (copy instanceof SVGElement) {
    pinMermaidColors(root, copy)
  }
  return copy
}

/** Some elements as a drawing of their own, with the definitions and groups that style them. */
export const boardPicture = (
  root: SVGSVGElement,
  elements: readonly SVGGraphicsElement[]
): BoardPicture => asWritten(root, () => pictureOf(root, elements))

function pictureOf(root: SVGSVGElement, elements: readonly SVGGraphicsElement[]): BoardPicture {
  const kept = new Set<Element>(elements)
  const around = new Set<Element>()
  for (const element of elements) {
    let parent: Element | null = element.parentElement
    while (parent && !around.has(parent) && root.contains(parent)) {
      around.add(parent)
      parent = parent.parentElement
    }
  }
  const copyAround = (parent: Element): Element => {
    const copy = copyOf(parent, false)
    for (const child of parent.children) {
      if (kept.has(child) || child.matches(SHARED_DEFINITIONS)) {
        copy.append(copyOf(child, true))
      } else if (around.has(child)) {
        copy.append(copyAround(child))
      }
    }
    return copy
  }
  const copy = copyAround(root)
  const toDrawing = root.getScreenCTM()?.inverse()
  const boxes = elements.map((element) => element.getBoundingClientRect())
  const from = new DOMPoint(
    Math.min(...boxes.map((box) => box.left)),
    Math.min(...boxes.map((box) => box.top))
  ).matrixTransform(toDrawing)
  const to = new DOMPoint(
    Math.max(...boxes.map((box) => box.right)),
    Math.max(...boxes.map((box) => box.bottom))
  ).matrixTransform(toDrawing)
  const size = {
    width: to.x - from.x + 2 * ELEMENT_MARGIN,
    height: to.y - from.y + 2 * ELEMENT_MARGIN
  }
  copy.setAttribute(
    'viewBox',
    `${from.x - ELEMENT_MARGIN} ${from.y - ELEMENT_MARGIN} ${size.width} ${size.height}`
  )
  copy.setAttribute('width', String(size.width))
  copy.setAttribute('height', String(size.height))
  if (copy instanceof SVGElement) {
    pinMermaidColors(root, copy)
  }
  return { drawing: copy, size }
}
