import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { onReading } from '../contents/use-active-heading'
import type { ReaderView } from '../reader-session'

/** The heading above the line about the document; the editor has that line in a host of its own. */
function titleIn(body: HTMLElement): HTMLElement | null {
  const info = body.querySelector('.markdown-reader-info')
  const before = info?.previousElementSibling ?? info?.parentElement?.previousElementSibling
  return before instanceof HTMLElement && before.tagName === 'H1'
    ? before
    : (before?.querySelector('h1') ?? null)
}

/** The title of a document in the header above it, once the title itself is scrolled away. */
export function TitleInHeader({ view }: { view: ReaderView }): React.ReactNode {
  const [shown, setShown] = useState<{ slot: Element; title: string } | null>(null)
  useEffect(
    () =>
      onReading(view, () => {
        const { scroller, body } = view
        const title = titleIn(body)
        const text = title?.textContent?.trim()
        const isAway =
          title !== null &&
          title.getBoundingClientRect().bottom < scroller.getBoundingClientRect().top
        const slot =
          isAway && text
            ? scroller
                .closest('.markdown-reader')
                ?.parentElement?.closest(':has(> .editor-header)')
                ?.querySelector(':scope > .editor-header .markdown-reader-title')
            : null
        setShown((prior) =>
          slot && text
            ? prior?.slot === slot && prior.title === text
              ? prior
              : { slot, title: text }
            : null
        )
      }),
    [view]
  )
  return shown ? createPortal(shown.title, shown.slot) : null
}
