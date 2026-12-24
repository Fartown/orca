import { useEffect, useState, type RefObject } from 'react'

/** Drawn this far ahead of the reader, and put away again this far behind them. */
const NEAR = '800px'
const FAR = '2400px'

/** Whether the reader is close enough to `ref` for it to hold its content. */
export function useWithinReach(
  ref: RefObject<Element | null>,
  nearMargin = NEAR,
  farMargin = FAR
): boolean {
  const [within, setWithin] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    const watch = (margin: string, onSeen: (seen: boolean) => void): IntersectionObserver => {
      // The document scrolls in a box of its own, which only `scrollMargin` reaches into.
      const reach: IntersectionObserverInit & { scrollMargin: string } = {
        rootMargin: margin,
        scrollMargin: margin
      }
      const observer = new IntersectionObserver(
        (entries) => onSeen(entries.at(-1)?.isIntersecting === true),
        reach
      )
      observer.observe(element)
      return observer
    }
    const near = watch(nearMargin, (seen) => seen && setWithin(true))
    const far = watch(farMargin, (seen) => !seen && setWithin(false))
    return () => {
      near.disconnect()
      far.disconnect()
    }
  }, [farMargin, nearMargin, ref])
  return within
}
