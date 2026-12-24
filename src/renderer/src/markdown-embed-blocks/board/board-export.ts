import { renderImagePngDataUrl } from '@/components/editor/document-images/image-png-export'
import { pinMermaidColors } from '../../../../shared/document-preview/mermaid-diagram'
import type { PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import { svgMarkupDataUri } from '../../../../shared/file-preview/svg-document'
import { embedPictures } from './board-pictures'

const SHARED_DEFINITIONS =
  'defs, style, symbol, marker, linearGradient, radialGradient, pattern, filter, clipPath, mask'
/** Room for the outline and shadow that an element's own box leaves out. */
const ELEMENT_MARGIN = 12
const REVOKE_MS = 30_000

type Picture = { drawing: Element; size: PanZoomSize }

function copyOf(element: Element, deep: boolean): Element {
  const copy = element.cloneNode(deep)
  if (!(copy instanceof Element)) {
    throw new Error('A drawing holds only elements')
  }
  return copy
}

export const drawingMarkup = (drawing: Element): string =>
  new XMLSerializer().serializeToString(drawing)

/** The whole drawing to use away from the page, which a Mermaid diagram takes its colours from. */
export function standaloneDrawing(root: SVGSVGElement): Element {
  const copy = copyOf(root, true)
  if (copy instanceof SVGElement) {
    pinMermaidColors(root, copy)
  }
  return copy
}

/** Some elements as a drawing of their own, with the definitions and groups that style them. */
export function boardPicture(
  root: SVGSVGElement,
  elements: readonly SVGGraphicsElement[]
): Picture {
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

export async function picturePng(
  { drawing, size }: Picture,
  background: string | null
): Promise<string> {
  await embedPictures(drawing)
  return renderImagePngDataUrl(svgMarkupDataUri(drawingMarkup(drawing)), size, background, true)
}

export function downloadFile(name: string, content: Blob | string): void {
  const url = typeof content === 'string' ? content : URL.createObjectURL(content)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  if (typeof content !== 'string') {
    window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS)
  }
}
