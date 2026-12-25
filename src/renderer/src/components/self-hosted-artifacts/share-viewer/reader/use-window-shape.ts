import { useEffect, useState, type RefObject } from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'

export const useIsPhone = (): boolean => useMediaQuery('(max-width: 767px)')

/** Without the scroll bar, and how wide that is. */
export function useScrollerWidth(scroller: RefObject<HTMLElement | null>): {
  viewport: number
  scrollbar: number
} {
  const [width, setWidth] = useState(() => ({ viewport: window.innerWidth, scrollbar: 0 }))
  useEffect(() => {
    const element = scroller.current
    if (!element) {
      return
    }
    const read = (): void => {
      const viewport = element.clientWidth
      const scrollbar = element.offsetWidth - viewport
      setWidth((prior) =>
        prior.viewport === viewport && prior.scrollbar === scrollbar
          ? prior
          : { viewport, scrollbar }
      )
    }
    const observer = new ResizeObserver(read)
    observer.observe(element)
    read()
    return () => observer.disconnect()
  }, [scroller])
  return width
}

const LEAVE_MS = 240

/** A panel that is closed stays until it has slid out. */
export function usePresence(isOpen: boolean): boolean {
  const [isPresent, setIsPresent] = useState(isOpen)
  if (isOpen && !isPresent) {
    setIsPresent(true)
  }
  useEffect(() => {
    if (isOpen) {
      return
    }
    const timer = setTimeout(() => setIsPresent(false), LEAVE_MS)
    return () => clearTimeout(timer)
  }, [isOpen])
  return isOpen || isPresent
}
