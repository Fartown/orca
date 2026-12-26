import { useState } from 'react'
import { ReadingProgress } from '@/components/markdown-reader/layout/ReadingProgress'

/** Once the elements that it reads are there. */
export function ShareReadingProgress({
  scroller,
  body
}: {
  scroller: React.RefObject<HTMLElement | null>
  body: React.RefObject<HTMLElement | null>
}): React.JSX.Element | null {
  const [view, setView] = useState<{ scroller: HTMLElement; body: HTMLElement } | null>(null)
  const setUp = (element: HTMLElement | null): void => {
    if (element && !view && scroller.current && body.current) {
      setView({ scroller: scroller.current, body: body.current })
    }
  }
  return view ? <ReadingProgress view={view} /> : <span ref={setUp} hidden />
}
