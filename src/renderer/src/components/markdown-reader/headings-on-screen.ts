export type HeadingOnScreen = { id: string; element: Element }

/** The last of `headings` that starts above `top`; those in a closed section are not on the screen. */
export function headingAbove(
  headings: readonly HeadingOnScreen[],
  top: number
): string | undefined {
  let found: string | undefined
  for (const { id, element } of headings) {
    const rect = element.getBoundingClientRect()
    if (rect.height === 0) {
      continue
    }
    if (rect.top > top) {
      break
    }
    found = id
  }
  return found
}

const FROM_TOP = 0.3

/** Where to scroll for `rect`, which is on the screen now, to be in the upper part of the window. */
export function upperPlaceOf(scroller: HTMLElement, rect: DOMRect): number {
  const { top, height } = scroller.getBoundingClientRect()
  return Math.max(0, rect.top - top + scroller.scrollTop - height * FROM_TOP)
}

/** Wide tables and long lines of code scroll by themselves. */
const SCROLLS_SIDEWAYS = 'pre, .tableWrapper, .katex-display'
const FROM_LEFT = 24

export function revealSideways(element: Element | null, rect: DOMRect): void {
  const scroller = element?.closest(SCROLLS_SIDEWAYS)
  if (!scroller) {
    return
  }
  const { left, right } = scroller.getBoundingClientRect()
  if (rect.left < left || rect.right > right) {
    scroller.scrollLeft += rect.left - left - FROM_LEFT
  }
}
