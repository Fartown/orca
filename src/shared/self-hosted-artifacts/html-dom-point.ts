import type { HtmlPoint } from './html-anchor'
import { htmlPoint } from './html-quote'

export const PRIVATE_HTML =
  'input,textarea,select,datalist,[contenteditable]:not([contenteditable="false" i]),[role="textbox"],[role="searchbox"]'

export function domPoint(node: Node, offset: number): HtmlPoint {
  const path: number[] = []
  const ancestors: Element[] = []
  const doc = node.ownerDocument!
  const body = doc.body
  for (let cur: Node | null = node; cur; cur = cur.parentElement) {
    if (cur instanceof doc.defaultView!.Element) {
      ancestors.push(cur)
    }
    if (cur === body || !cur.parentNode) {
      break
    }
    path.push(Array.prototype.indexOf.call(cur.parentNode.childNodes, cur))
  }
  return htmlPoint(
    path.toReversed(),
    ancestors.toReversed().map((el) => ({
      tag: el.localName,
      attr: (name) => el.getAttribute(name)
    })),
    offset
  )
}

export function nodeAtPoint(doc: Document, point: HtmlPoint): Node | undefined {
  let node: Node | undefined = doc.body
  for (const index of point.path) {
    node = node?.childNodes[index]
  }
  return node
}

export function isHiddenElement(element: Element): boolean {
  const style = element.ownerDocument.defaultView!.getComputedStyle(element)
  return (
    element.hasAttribute('hidden') ||
    style.display === 'none' ||
    style.visibility !== 'visible' ||
    style.contentVisibility === 'hidden' ||
    style.opacity === '0'
  )
}
