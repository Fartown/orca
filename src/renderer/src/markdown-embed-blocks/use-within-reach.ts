import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'

/** Drawn this far ahead of the reader, and put away again this far behind them. */
const NEAR = '800px'
const FAR = '2400px'

/** The document scrolls in a box of its own, which only `scrollMargin` reaches into. */
const reaching = (margin: string): IntersectionObserverInit & { scrollMargin: string } => ({
  rootMargin: margin,
  scrollMargin: margin
})

/** Whether the reader is close enough to `ref` for it to hold its content. */
export function useWithinReach(
  ref: RefObject<Element | null>,
  nearMargin = NEAR,
  farMargin = FAR
): boolean {
  const [within, setWithin] = useState(false)
  // An observer answers a frame later: what is on screen from the start would come up empty.
  useLayoutEffect(() => {
    const box = ref.current?.getClientRects()[0]
    const near = Number.parseFloat(nearMargin)
    if (box && box.bottom > -near && box.top < window.innerHeight + near) {
      setWithin(true)
    }
  }, [nearMargin, ref])
  useEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    const near = new IntersectionObserver((entries) => {
      if (entries.at(-1)?.isIntersecting) {
        setWithin(true)
      }
    }, reaching(nearMargin))
    const far = new IntersectionObserver((entries) => {
      if (!entries.at(-1)?.isIntersecting) {
        setWithin(false)
      }
    }, reaching(farMargin))
    near.observe(element)
    far.observe(element)
    return () => {
      near.disconnect()
      far.disconnect()
    }
  }, [farMargin, nearMargin, ref])
  return within
}
