/** How far the reader has to scroll until they see `element`; 0 once they do. */
export function distanceFromWindow(element: Element): number {
  const { top, bottom } = element.getBoundingClientRect()
  const height = element.ownerDocument.defaultView?.innerHeight ?? window.innerHeight
  return Math.max(0, top - height, -bottom)
}
