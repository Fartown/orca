import { useEffect, useState, type RefObject } from 'react'

/** Whether the large title went out at the top, `below` pixels down from it. */
export function useTitleAway(
  scroller: RefObject<HTMLElement | null>,
  below: number,
  isPhone: boolean,
  /** Another one when the text, and the title in it, was drawn anew. */
  drawing: string
): boolean {
  const [isAway, setIsAway] = useState(false)
  useEffect(() => {
    const title = scroller.current?.querySelector('.share-title h1')
    if (!title || isPhone) {
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => setIsAway(entry !== undefined && !entry.isIntersecting),
      { root: scroller.current, rootMargin: `-${below}px 0px 0px` }
    )
    observer.observe(title)
    return () => observer.disconnect()
  }, [scroller, below, isPhone, drawing])
  return isAway
}
