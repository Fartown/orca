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

/** Scrolls `rect`, which is on the screen now, to the middle of the window. */
export function centerOf(scroller: HTMLElement, rect: DOMRect): number {
  const { top, height } = scroller.getBoundingClientRect()
  return Math.max(0, rect.top - top + scroller.scrollTop - Math.max(24, (height - rect.height) / 2))
}
