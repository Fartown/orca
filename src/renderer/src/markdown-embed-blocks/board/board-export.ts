import { renderImagePngDataUrl } from '@/components/editor/document-images/image-png-export'
import { pinMermaidColors } from '../../../../shared/document-preview/mermaid-diagram'
import type { PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import { svgMarkupDataUri } from '../../../../shared/file-preview/svg-document'

const SHARED_DEFINITIONS =
  'defs, style, symbol, marker, linearGradient, radialGradient, pattern, filter, clipPath, mask'
/** Room for the outline and shadow that an element's own box leaves out. */
const ELEMENT_MARGIN = 12
const REVOKE_MS = 30_000

type Picture = { markup: string; size: PanZoomSize }

function copyOf(element: Element, deep: boolean): Element {
  const copy = element.cloneNode(deep)
  if (!(copy instanceof Element)) {
    throw new Error('A drawing holds only elements')
  }
  return copy
}

const serialize = (element: Element): string => new XMLSerializer().serializeToString(element)

/** A Mermaid diagram reads its colours from the page; a file of it has to bring them. */
export function standaloneBoard(root: SVGSVGElement): string {
  const copy = copyOf(root, true)
  if (copy instanceof SVGElement) {
    pinMermaidColors(root, copy)
  }
  return serialize(copy)
}

/** One element as a drawing of its own, with the definitions and groups around it that style it. */
export function boardElementPicture(root: SVGSVGElement, element: SVGGraphicsElement): Picture {
  let copy = copyOf(element, true)
  for (let parent: Element | null = element.parentElement; parent; parent = parent.parentElement) {
    const around = copyOf(parent, false)
    for (const child of parent.children) {
      if (child.matches(SHARED_DEFINITIONS)) {
        around.append(copyOf(child, true))
      }
    }
    around.append(copy)
    copy = around
    if (parent === root) {
      break
    }
  }
  const toDrawing = root.getScreenCTM()?.inverse()
  const { left, top, right, bottom } = element.getBoundingClientRect()
  const from = new DOMPoint(left, top).matrixTransform(toDrawing)
  const to = new DOMPoint(right, bottom).matrixTransform(toDrawing)
  const box = {
    x: from.x - ELEMENT_MARGIN,
    y: from.y - ELEMENT_MARGIN,
    width: to.x - from.x + 2 * ELEMENT_MARGIN,
    height: to.y - from.y + 2 * ELEMENT_MARGIN
  }
  copy.setAttribute('viewBox', `${box.x} ${box.y} ${box.width} ${box.height}`)
  copy.setAttribute('width', String(box.width))
  copy.setAttribute('height', String(box.height))
  if (copy instanceof SVGElement) {
    pinMermaidColors(root, copy)
  }
  return { markup: serialize(copy), size: { width: box.width, height: box.height } }
}

export function picturePng({ markup, size }: Picture, background: string | null): Promise<string> {
  return renderImagePngDataUrl(svgMarkupDataUri(markup), size, background, true)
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
