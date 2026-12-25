import { useEffect, useState, type RefObject } from 'react'
import { useRouteShown } from '../../navigation/route-shown'
import { scrollerAround } from './page-place'

/** How far past the screen a page is started, in screens: what is scrolled to is there already. */
const REACH = '75% 0px'

/** Whether an element is on the screen, or the reader may soon get to it. */
export function useNearScreen(ref: RefObject<Element | null>): boolean {
  const [near, setNear] = useState(false)
  // What scrolls it may be out of sight itself, which an observer in there does not tell.
  const isSeen = useRouteShown()
  useEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    const reach = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)?.isIntersecting === true),
      { root: scrollerAround(element), rootMargin: REACH }
    )
    reach.observe(element)
    return () => reach.disconnect()
  }, [ref])
  return near && isSeen
}
