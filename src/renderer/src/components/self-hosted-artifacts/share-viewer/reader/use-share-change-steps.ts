import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import { nextChange, showChange } from '@/components/markdown-reader/changes/changes-in-text'
import type { ComparedDocument } from '@/components/markdown-reader/changes/compare-documents'

const BAR = 64

export type ShareChangeSteps = {
  isComparing: boolean
  at: number
  start: () => void
  stop: () => void
  goTo: (at: number) => void
}

/** Shows what changed in the text itself, and goes from one place to the next. */
export function useShareChangeSteps({
  body: bodyRef,
  scroller: scrollerRef,
  compared,
  onDrawn
}: {
  body: RefObject<HTMLElement | null>
  scroller: RefObject<HTMLElement | null>
  compared: ComparedDocument | null
  onDrawn: (next: (revision: number) => number) => void
}): ShareChangeSteps {
  const [isAsked, setIsAsked] = useState(false)
  const [at, setAt] = useState(0)
  const isComparing = isAsked && compared !== null
  // Comments are found again in a text that was drawn anew.
  useLayoutEffect(() => onDrawn((revision) => revision + 1), [isComparing, onDrawn])
  const goTo = useCallback(
    (next?: number): void => {
      const body = bodyRef.current
      const scroller = scrollerRef.current
      if (body && scroller) {
        const place = next ?? nextChange({ body, scroller }, BAR)
        setAt(place)
        showChange({ body, scroller }, place)
      }
    },
    [bodyRef, scrollerRef]
  )
  useEffect(() => {
    if (isComparing) {
      goTo()
    }
  }, [isComparing, goTo])
  return {
    isComparing,
    at: Math.min(at, Math.max(0, (compared?.changes ?? 1) - 1)),
    start: () => setIsAsked(true),
    stop: () => setIsAsked(false),
    goTo
  }
}
