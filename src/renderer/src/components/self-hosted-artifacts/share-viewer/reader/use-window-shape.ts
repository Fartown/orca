import { useEffect, useState } from 'react'
import { useMediaQuery } from '@/hooks/use-media-query'

export const useIsPhone = (): boolean => useMediaQuery('(max-width: 767px)')

/** The width of the window without the scroll bar. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => document.documentElement.clientWidth)
  useEffect(() => {
    const read = (): void => setWidth(document.documentElement.clientWidth)
    // Not on `resize`: in Safari the scroll bar comes with the text, and takes its width then.
    const observer = new ResizeObserver(read)
    observer.observe(document.documentElement)
    return () => observer.disconnect()
  }, [])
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
