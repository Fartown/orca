import { useLayoutEffect, useState, type RefObject } from 'react'

/** Drawn this far ahead of the reader, and put away again this far behind them. */
const NEAR = '800px'
const FAR = '2400px'

/** What `element` scrolls in, past any code or table that only scrolls sideways. */
function scrollerOf(element: Element): Element | null {
  let around = element.parentElement
  while (
    around &&
    !(
      around.scrollHeight > around.clientHeight &&
      /auto|scroll/.test(getComputedStyle(around).overflowY)
    )
  ) {
    around = around.parentElement
  }
  return around && around.contains(element.ownerDocument.body) ? null : around
}

/** The app clips its panes, which a margin around the window does not get past: it goes around the scroller. */
export const reaching = (element: Element, margin: string): IntersectionObserverInit => ({
  root: scrollerOf(element),
  rootMargin: margin
})

function watchReach(
  element: Element,
  nearMargin: string,
  farMargin: string,
  onChange: (within: boolean) => void
): () => void {
  // An observer answers a frame later: what is on screen from the start would come up empty.
  const box = element.getClientRects()[0]
  const reach = Number.parseFloat(nearMargin)
  if (box && box.bottom > -reach && box.top < window.innerHeight + reach) {
    onChange(true)
  }
  const near = new IntersectionObserver(
    (entries) => entries.at(-1)?.isIntersecting && onChange(true),
    reaching(element, nearMargin)
  )
  const far = new IntersectionObserver(
    (entries) => entries.at(-1)?.isIntersecting || onChange(false),
    reaching(element, farMargin)
  )
  near.observe(element)
  far.observe(element)
  return () => {
    near.disconnect()
    far.disconnect()
  }
}

/** Whether the reader is close enough to `ref` for it to hold its content. */
export function useWithinReach(
  ref: RefObject<Element | null>,
  nearMargin = NEAR,
  farMargin = FAR
): boolean {
  const [within, setWithin] = useState(false)
  useLayoutEffect(
    () => (ref.current ? watchReach(ref.current, nearMargin, farMargin, setWithin) : undefined),
    [farMargin, nearMargin, ref]
  )
  return within
}
