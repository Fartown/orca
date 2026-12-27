import { useEffect, useState, type RefObject } from 'react'
import { reaching } from './use-within-reach'

/** The file of a page is read before the page is to start. */
const NEAR = '2400px'

/** Turns true, and stays true, once the reader may soon get to `ref`. */
export function useNearViewport(ref: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (near || !element) {
      return
    }
    const observer = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setNear(true),
      reaching(element, NEAR)
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near, ref])
  return near
}
