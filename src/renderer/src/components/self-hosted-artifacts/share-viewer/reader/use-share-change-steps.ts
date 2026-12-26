import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react'
import {
  changeTop,
  flashChange,
  nextChange
} from '@/components/markdown-reader/changes/changes-in-text'
import type { ComparedDocument } from '@/components/markdown-reader/changes/compare-documents'
import type { SharePlace } from './use-share-place'

const BAR = 64

export type ShareChangeSteps = {
  at: number
  goTo: (at: number) => void
  /** To the one that is on the screen or after it. */
  goToNearest: () => void
}

/** Goes from one place that changed to the next, while what changed is shown in the text. */
export function useShareChangeSteps({
  body: bodyRef,
  scroller: scrollerRef,
  compared,
  isComparing,
  goTo: goToPlace,
  onDrawn
}: {
  body: RefObject<HTMLElement | null>
  scroller: RefObject<HTMLElement | null>
  compared: ComparedDocument | null
  isComparing: boolean
  goTo: SharePlace['goTo']
  onDrawn: (next: (revision: number) => number) => void
}): ShareChangeSteps {
  const [at, setAt] = useState(0)
  // Comments are found again in a text that was drawn anew.
  useLayoutEffect(() => onDrawn((revision) => revision + 1), [isComparing, compared, onDrawn])
  const goTo = useCallback(
    (next: number): void => {
      setAt(next)
      goToPlace(() => {
        const body = bodyRef.current
        const scroller = scrollerRef.current
        return body && scroller ? changeTop({ body, scroller }, next) : null
      })
      if (bodyRef.current) {
        flashChange(bodyRef.current, next)
      }
    },
    [bodyRef, scrollerRef, goToPlace]
  )
  const goToNearest = useCallback((): void => {
    const body = bodyRef.current
    const scroller = scrollerRef.current
    if (body && scroller) {
      goTo(nextChange({ body, scroller }, BAR))
    }
  }, [bodyRef, scrollerRef, goTo])
  useEffect(() => {
    if (isComparing) {
      goToNearest()
    }
  }, [isComparing, goToNearest])
  return { at: Math.min(at, Math.max(0, (compared?.changes ?? 1) - 1)), goTo, goToNearest }
}
