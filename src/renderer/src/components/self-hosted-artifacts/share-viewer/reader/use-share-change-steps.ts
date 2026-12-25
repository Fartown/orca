import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import type { ComparedDocument } from '@/components/markdown-reader/changes/compare-documents'
import {
  motionSafeScrollBehavior,
  readPrefersReducedMotion
} from '@/hooks/theme/usePrefersReducedMotion'

const BAR = 64

const placesIn = (body: HTMLElement | null): HTMLElement[] => [
  ...(body?.querySelectorAll<HTMLElement>('[data-orca-change]') ?? [])
]

export type ShareChangeSteps = {
  isComparing: boolean
  at: number
  start: () => void
  stop: () => void
  goTo: (at: number) => void
}

/** Shows what changed in the text itself, and goes from one place to the next. */
export function useShareChangeSteps({
  body,
  scroller,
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

  const goTo = (next: number): void => {
    setAt(next)
    const place = placesIn(body.current)[next]
    const view = scroller.current
    if (!place || !view) {
      return
    }
    // Of a long list, the item.
    const target = place.querySelector('.orca-added, .orca-removed') ?? place
    const top = target.getBoundingClientRect().top - view.getBoundingClientRect().top
    view.scrollTo({
      top: Math.max(0, view.scrollTop + top - Math.max(view.clientHeight / 4, 160)),
      behavior: motionSafeScrollBehavior()
    })
    if (!readPrefersReducedMotion()) {
      place.animate(
        { backgroundColor: ['color-mix(in srgb, currentColor 14%, transparent)', 'transparent'] },
        { duration: 1600, easing: 'ease-in' }
      )
    }
  }
  useEffect(() => {
    if (isComparing) {
      const next = placesIn(body.current).findIndex(
        (place) => place.getBoundingClientRect().bottom > BAR
      )
      goTo(Math.max(0, next))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when it starts
  }, [isComparing])
  return {
    isComparing,
    at: Math.min(at, Math.max(0, (compared?.changes ?? 1) - 1)),
    start: () => setIsAsked(true),
    stop: () => setIsAsked(false),
    goTo
  }
}
