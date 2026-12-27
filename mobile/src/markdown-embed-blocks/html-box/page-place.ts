import type { CSSProperties } from 'react'

/** Of the bar over a page in the document. */
export const PAGE_BAR_HEIGHT = 28

/** The room of a page in the document: as tall as it is, and as a screen while that is not known. */
export function roomForPage(height: number | null): CSSProperties {
  return {
    paddingTop: PAGE_BAR_HEIGHT,
    ...(height === null ? { aspectRatio: '16 / 9' } : { height })
  }
}

/** The part of the screen that scrolls an element; null when the whole page does. */
export function scrollerAround(element: Element): Element | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(node).overflowY)) {
      return node
    }
  }
  return null
}

/** How far an element is above or below the screen, in pixels; one put out of sight is farther than any. */
export function distanceFromScreen(element: Element | null): number {
  if (
    !element ||
    element.getClientRects().length === 0 ||
    getComputedStyle(element).visibility === 'hidden'
  ) {
    return Infinity
  }
  const { top, bottom } = element.getBoundingClientRect()
  return Math.max(top - innerHeight, -bottom, 0)
}

/** Scrolls to a part of a frame, given in pixels from the frame's top, the way `scrollIntoView` would. */
export function revealInFrame(
  frame: Element,
  { top, bottom, at }: { top: number; bottom: number; at: string }
): void {
  const scroller = scrollerAround(frame) ?? document.documentElement
  const view = scroller.getBoundingClientRect()
  const from = frame.getBoundingClientRect().top
  const toStart = from + top - Math.max(view.top, 0)
  const toEnd = from + bottom - Math.min(view.bottom, innerHeight)
  const isInView = toStart >= 0 && toEnd <= 0
  const distance =
    at === 'end'
      ? toEnd
      : at === 'center'
        ? (toStart + toEnd) / 2
        : at === 'nearest'
          ? isInView
            ? 0
            : Math.abs(toStart) < Math.abs(toEnd)
              ? toStart
              : toEnd
          : toStart
  scroller.scrollBy({ top: distance })
}
