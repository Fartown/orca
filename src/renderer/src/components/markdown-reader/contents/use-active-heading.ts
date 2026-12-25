import { useEffect, useState } from 'react'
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
  scroller.addEventListener('scroll', schedule, { passive: true })
  schedule()
  return () => {
    cancelAnimationFrame(frame)
    sizes.disconnect()
    scroller.removeEventListener('scroll', schedule)
  }
}

export function useActiveHeading(view: ReaderView | null): string | undefined {
  const [active, setActive] = useState<string>()
  useEffect(() => {
    if (!view) {
      return
    }
    return onReading(view, () => {
      const { scroller } = view
      const isAtEnd =
        scroller.scrollTop > 0 &&
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - AT_THE_END
      const { top, bottom } = scroller.getBoundingClientRect()
      setActive(view.headingAt(isAtEnd ? bottom : top + READ_FROM))
    })
  }, [view])
  return active
}
