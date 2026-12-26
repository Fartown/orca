import { useCallback, useEffect, useRef, useState } from 'react'
import { scrollSource } from '../layout/scroller-box'
import type { ReaderView } from '../reader-session'

/** A heading is read from when it is this far below the top. */
const READ_FROM = 96
const AT_THE_END = 4

/** Calls `read` when what is on the screen may have changed, at most once a frame. */
export function onReading(
  { scroller, body }: Pick<ReaderView, 'scroller' | 'body'>,
  read: () => void
): () => void {
  let frame = 0
  const schedule = (): void => {
    frame ||= requestAnimationFrame(() => {
      frame = 0
      read()
    })
  }
  const sizes = new ResizeObserver(schedule)
  sizes.observe(body)
  sizes.observe(scroller)
  const source = scrollSource(scroller)
  source.addEventListener('scroll', schedule, { passive: true })
  schedule()
  return () => {
    cancelAnimationFrame(frame)
    sizes.disconnect()
    source.removeEventListener('scroll', schedule)
  }
}

export type ActiveHeading = {
  activeId: string | undefined
  /** Stays at a heading that was gone to, although the end of the text is reached before it. */
  hold: (id: string) => void
}

/** After these the reader is on the way to somewhere else. */
const INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const

export function useActiveHeading(view: ReaderView | null): ActiveHeading {
  const [activeId, setActiveId] = useState<string>()
  const held = useRef<string | null>(null)
  useEffect(() => {
    if (!view) {
      return
    }
    const release = (): void => {
      held.current = null
    }
    for (const input of INPUTS) {
      window.addEventListener(input, release, { capture: true, passive: true })
    }
    const stop = onReading(view, () => {
      const { scroller } = view
      const isAtEnd =
        scroller.scrollTop > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - AT_THE_END
      const { top, bottom } = scroller.getBoundingClientRect()
      setActiveId(held.current ?? view.headingAt(isAtEnd ? bottom : top + READ_FROM))
    })
    return () => {
      stop()
      for (const input of INPUTS) {
        window.removeEventListener(input, release, { capture: true })
      }
    }
  }, [view])
  const hold = useCallback((id: string): void => {
    held.current = id
    setActiveId(id)
  }, [])
  return { activeId, hold }
}
