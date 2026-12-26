import { scrollerTop } from '@/components/markdown-reader/layout/scroller-box'

const ABOVE = 80
const BELOW = 24
/** Of the height that is seen, where the text comes to be. */
const DOWN = 0.3
const SIDE = 24

/** Brings text of a wide table or a long line of code into its box. */
export function revealSideways(element: Element | null, rect: DOMRect): void {
  const box = element?.closest<HTMLElement>('pre, .tableWrapper, .katex-display')
  if (!box) {
    return
  }
  const { left, right } = box.getBoundingClientRect()
  if (rect.left < left || rect.right > right) {
    box.scrollLeft += rect.left - left - SIDE
  }
}

/** Whether all of it is seen; `free` is the part of the window that nothing covers, from its top. */
export function isInSight(rects: readonly DOMRect[], free = 1): boolean {
  const view = window.visualViewport
  const height = view?.height ?? window.innerHeight
  const from = view?.offsetTop ?? 0
  const top = Math.min(...rects.map((rect) => rect.top)) - from
  const bottom = Math.max(...rects.map((rect) => rect.bottom)) - from
  return rects.length > 0 && top > ABOVE && bottom < height * free - BELOW
}

/** Where `scroller` has to be for the first line to be in the upper part of what is seen. */
export function topToReveal(scroller: HTMLElement, first: DOMRect): number {
  const view = window.visualViewport
  const height = view?.height ?? scroller.clientHeight
  return (
    scroller.scrollTop + first.top - scrollerTop(scroller) - (view?.offsetTop ?? 0) - height * DOWN
  )
}
