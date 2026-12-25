import { useEffect, useState } from 'react'
import { Check, Hash } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useReaderDocument } from '../reader-document'
import { useReaderSnapshot } from '../reader-session'
import { flatHeadings } from './ContentsPanel'
import { sectionLink } from './section-link'

const COPIED_MS = 1600

/** On the left of the heading that is pointed at: copies a link to its section, for another document or an agent. */
export function HeadingLink(): React.JSX.Element | null {
  const t = useTranslate()
  const reader = useReaderDocument()
  const view = useReaderSnapshot((snapshot) => snapshot.view)
  const [pointed, setPointed] = useState<{ element: Element; id: string; top: number } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  useEffect(() => {
    if (!view) {
      return
    }
    const { scroller, body, contents } = view
    const ids = new Set(flatHeadings(contents).map(({ id }) => id))
    const onMove = ({ target, clientY }: PointerEvent): void => {
      if (!(target instanceof Element) || target.closest('.markdown-reader-heading-link')) {
        return
      }
      const heading = target.closest('h1,h2,h3,h4,h5,h6')
      setPointed((prior) => {
        if (!heading || !body.contains(heading) || !ids.has(heading.id)) {
          const rect = prior?.element.getBoundingClientRect()
          // Still level with it, on the way to its link.
          return rect && clientY >= rect.top && clientY <= rect.bottom ? prior : null
        }
        if (prior?.element === heading) {
          return prior
        }
        const { top, height } = heading.getBoundingClientRect()
        return {
          element: heading,
          id: heading.id,
          top: top - scroller.getBoundingClientRect().top + scroller.scrollTop + height / 2 - 10
        }
      })
    }
    scroller.addEventListener('pointermove', onMove, { passive: true })
    return () => scroller.removeEventListener('pointermove', onMove)
  }, [view])
  useEffect(() => {
    if (copied !== null) {
      const timer = setTimeout(() => setCopied(null), COPIED_MS)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [copied])
  if (!reader || !pointed) {
    return null
  }
  const label = t('markdownReader.contents.copyLink', 'Copy a link to this section')
  return (
    <button
      type="button"
      className="markdown-reader-heading-link"
      data-orca-export-hide="true"
      style={{ top: pointed.top }}
      aria-label={label}
      title={label}
      onClick={() => {
        const section = flatHeadings(view?.contents ?? []).find(({ id }) => id === pointed.id)
        if (section) {
          void window.api.ui
            .writeClipboardText(sectionLink(reader.file.relativePath, section))
            .then(() => setCopied(pointed.id))
        }
      }}
    >
      {copied === pointed.id ? <Check aria-hidden /> : <Hash aria-hidden />}
    </button>
  )
}
