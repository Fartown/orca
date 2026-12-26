import { useEffect, useState } from 'react'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import type { ReaderView } from '../reader-session'

const SLIDE_MS = 240
const EASING = 'cubic-bezier(0.2, 0, 0, 1)'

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
    const timer = setTimeout(() => setIsPresent(false), SLIDE_MS)
    return () => clearTimeout(timer)
  }, [isOpen])
  return isOpen || isPresent
}

/** Panels that are there when a document opens do not slide in; those opened later do. */
export function useIsSettled(key: string | null): boolean {
  const [settled, setSettled] = useState<string | null>(null)
  useEffect(() => {
    if (key === null) {
      return
    }
    const timer = setTimeout(() => setSettled(key), SLIDE_MS)
    return () => clearTimeout(timer)
  }, [key])
  return key !== null && settled === key
}

const FIND = '.markdown-preview-search, .rich-markdown-search'

/** Moves the text, and what is drawn beside it, from where it was `moved` pixels away. */
export function slideText({ scroller }: Pick<ReaderView, 'scroller'>, moved: number): void {
  if (moved === 0 || readPrefersReducedMotion()) {
    return
  }
  // What is still on its way would make the pane scroll sideways.
  scroller.style.overflowX = 'hidden'
  const moving = Array.from(scroller.children).filter((child) => !child.matches(FIND))
  const slides = moving.map((child) =>
    child.animate({ translate: [`${moved}px`, '0'] }, { duration: SLIDE_MS, easing: EASING })
  )
  void Promise.allSettled(slides.map(({ finished }) => finished)).then(() => {
    // Another one may have begun meanwhile, so not what it was before this one.
    scroller.style.removeProperty('overflow-x')
  })
}
