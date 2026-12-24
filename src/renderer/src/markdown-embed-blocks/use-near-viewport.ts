import { useEffect, useState, type RefObject } from 'react'

const NEAR = '600px'

/** Turns true, and stays true, once the reader has come within a few hundred pixels of `ref`. */
export function useNearViewport(ref: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (near || !element) {
      return
    }
    // The document scrolls in a box of its own, which only `scrollMargin` reaches into.
    const reach: IntersectionObserverInit & { scrollMargin: string } = {
      rootMargin: NEAR,
      scrollMargin: NEAR
    }
    const observer = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setNear(true),
      reach
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near, ref])
  return near
}
