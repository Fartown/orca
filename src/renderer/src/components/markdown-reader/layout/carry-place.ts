import { useLayoutEffect, useRef } from 'react'
import {
  scrollTopCache,
  setWithLRU
} from '../../editor/model-lifetime/retention/editor-view-state-cache'
import { onReading } from '../contents/use-active-heading'
import type { ReaderView } from '../reader-session'

type Kind = ReaderView['kind']
/** How far below which heading the text was read. */
type Place = { kind: Kind; heading: number; below: number }

const SETTLE_FRAMES = 40
const SCROLL_INPUTS = ['wheel', 'pointerdown', 'keydown'] as const

const headingsIn = (view: ReaderView): HTMLElement[] =>
  Array.from(view.body.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6'))

function onScrollInput(scroller: HTMLElement, act: () => void): () => void {
  for (const input of SCROLL_INPUTS) {
    scroller.addEventListener(input, act, { passive: true })
  }
  return () => {
    for (const input of SCROLL_INPUTS) {
      scroller.removeEventListener(input, act)
    }
  }
}

/** Null above the first heading; undefined when nothing is on the screen to tell it from. */
function placeIn(view: ReaderView): Place | null | undefined {
  const { scroller, body, kind } = view
  if (!body.isConnected || scroller.clientHeight === 0) {
    return undefined
  }
  const { top } = scroller.getBoundingClientRect()
  const tops = headingsIn(view).map((heading) => heading.getBoundingClientRect().top)
  const heading = tops.findLastIndex((at) => at <= top)
  return heading === -1 ? null : { kind, heading, below: top - tops[heading]! }
}

/**
 * Before the text in the tree: the view that comes next looks up where it was scrolled to when it
 * is mounted, and finds the place of the one that was there before.
 */
export function CarryPlace({ viewKey, kind }: { viewKey: string; kind: Kind }): null {
  const last = useRef({ viewKey, kind })
  useLayoutEffect(() => {
    const from = last.current
    last.current = { viewKey, kind }
    const top =
      from.viewKey === viewKey && from.kind !== kind
        ? scrollTopCache.get(`${viewKey}:${from.kind}`)
        : undefined
    if (top !== undefined) {
      setWithLRU(scrollTopCache, `${viewKey}:${kind}`, top)
    }
  }, [viewKey, kind])
  return null
}

/** The two views are not equally high above that place, so the next one is put right by the heading. */
export function useCarriedPlace(view: ReaderView | null): void {
  const read = useRef<Place | null>(null)
  useLayoutEffect(() => {
    if (!view || view.isLong) {
      return
    }
    const { scroller } = view
    const from = read.current
    let frame = 0
    let frames = 0
    let stopReading: (() => void) | undefined
    const follow = (): void => {
      cancelAnimationFrame(frame)
      if (!stopReading) {
        stopReading = onReading(view, () => {
          const place = placeIn(view)
          if (place !== undefined) {
            read.current = place
          }
        })
      }
    }
    const settle = (): void => {
      const heading = from && headingsIn(view)[from.heading]
      if (heading && scroller.scrollTop > 0) {
        const { top } = scroller.getBoundingClientRect()
        const moved = heading.getBoundingClientRect().top + from.below - top
        if (Math.abs(moved) > 1) {
          scroller.scrollTop += moved
        }
      }
      frames += 1
      if (frames < SETTLE_FRAMES) {
        frame = requestAnimationFrame(settle)
      } else {
        follow()
      }
    }
    // Whoever scrolls before it has settled has the place they scroll to.
    const stopWaiting = onScrollInput(scroller, follow)
    if (from && from.kind !== view.kind) {
      frame = requestAnimationFrame(settle)
    } else {
      follow()
    }
    return () => {
      cancelAnimationFrame(frame)
      stopReading?.()
      stopWaiting()
    }
  }, [view])
}
