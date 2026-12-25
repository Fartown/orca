import { useEffect, type RefObject } from 'react'

const FAR = 16
const START = 24

/** Puts the bar of a phone away while the text is read down, and back as soon as it goes up. */
export function useHideOnScroll(
  bar: RefObject<HTMLElement | null>,
  scroller: RefObject<HTMLElement | null>,
  isHeld: boolean
): void {
  useEffect(() => {
    const element = bar.current
    const from = scroller.current
    if (!element || !from || isHeld) {
      element?.removeAttribute('data-away')
      return
    }
    let isAway = false
    /** The highest place since it is shown, or the lowest since it is away. */
    let extreme = from.scrollTop
    const set = (next: boolean): void => {
      isAway = next
      extreme = from.scrollTop
      element.toggleAttribute('data-away', next)
    }
    const onScroll = (): void => {
      const { scrollTop } = from
      extreme = isAway ? Math.max(extreme, scrollTop) : Math.min(extreme, scrollTop)
      const isFar = Math.abs(scrollTop - extreme) > FAR
      if (isAway ? isFar || scrollTop < START : isFar && scrollTop > START) {
        set(!isAway)
      }
    }
    const show = (): void => set(false)
    from.addEventListener('scroll', onScroll, { passive: true })
    element.addEventListener('focusin', show)
    return () => {
      from.removeEventListener('scroll', onScroll)
      element.removeEventListener('focusin', show)
      element.removeAttribute('data-away')
    }
  }, [bar, scroller, isHeld])
}
