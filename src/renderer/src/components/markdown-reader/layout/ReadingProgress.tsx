import { useEffect, useRef } from 'react'
import { onReading } from '../contents/use-active-heading'
import type { ReaderView } from '../reader-session'

/** How much of the document is above the end of the window. */
export function ReadingProgress({
  view
}: {
  view: Pick<ReaderView, 'scroller' | 'body'>
}): React.JSX.Element {
  const bar = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      onReading(view, () => {
        const { scrollTop, scrollHeight, clientHeight } = view.scroller
        const rest = scrollHeight - clientHeight
        // Drawn without React: this is on every frame of a scroll.
        if (bar.current) {
          bar.current.style.transform = `scaleX(${rest > 0 ? Math.min(1, scrollTop / rest) : 0})`
        }
      }),
    [view]
  )
  return (
    <div className="markdown-reader-progress" aria-hidden>
      <div ref={bar} />
    </div>
  )
}
