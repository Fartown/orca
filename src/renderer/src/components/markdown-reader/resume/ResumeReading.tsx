import { useEffect, useEffectEvent, useState } from 'react'
import { ArrowRight, X } from 'lucide-react'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'
import { seenKey } from '../changes/seen-versions'
import { onReading } from '../contents/use-active-heading'
import type { ReaderDocument } from '../reader-document'
import { useReaderSnapshot, type ReaderView } from '../reader-session'
import { readReadingPlace, writeReadingPlace } from './reading-places'

/** From here on a document is read. */
const READ = 0.97
/** A heading is read from when it is this far below the top. */
const READ_FROM = 96
const SAVE_AFTER_MS = 200

/** Offers the place that a document was left at, until the reader is a window further. */
export function ResumeReading({
  view,
  headings,
  file,
  isHidden
}: {
  view: ReaderView
  /** Without the title of the document. */
  headings: readonly MarkdownTocItem[]
  file: ReaderDocument['file']
  isHidden: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const key = seenKey(file)
  const [left] = useState(() => readReadingPlace(key))
  const [isDecided, setIsDecided] = useState(left === null)
  const { scroller } = view
  const at = left ? headings.findIndex(({ id }) => id === left.id) : -1
  const isUnderWay = useReaderSnapshot((snapshot) => snapshot.isUnderWay)
  const isOffered = !isDecided && !isUnderWay && at > 0
  const leftId = left?.id

  const saveNow = useEffectEvent((): void => {
    const { scrollTop, scrollHeight, clientHeight } = scroller
    if (headings.length === 0 || clientHeight === 0) {
      return
    }
    const { top } = scroller.getBoundingClientRect()
    const isRead = (scrollTop + clientHeight) / scrollHeight >= READ
    const heading = headings.find(({ id }) => id === view.headingAt(top + READ_FROM))
    const rect = heading && view.rectOfHeading(heading.id)
    writeReadingPlace(
      key,
      heading && !isRead
        ? { id: heading.id, title: heading.title, offset: rect ? Math.round(top - rect.top) : 0 }
        : null
    )
  })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = onReading(view, () => {
      const { scrollTop, clientHeight } = scroller
      if (clientHeight === 0) {
        return
      }
      if (isOffered) {
        const reached = view.headingAt(scroller.getBoundingClientRect().top + READ_FROM)
        // The place it was left at stays until the reader has started again, or a tab came back to it.
        if (scrollTop <= clientHeight && reached !== leftId) {
          return
        }
        setIsDecided(true)
      }
      clearTimeout(timer)
      timer = setTimeout(saveNow, SAVE_AFTER_MS)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [view, scroller, isOffered, leftId])

  if (!left || !isOffered || isHidden) {
    return null
  }
  const resume = (): void => {
    setIsDecided(true)
    view.goToHeading(left.id)
    const rect = view.rectOfHeading(left.id)
    if (rect) {
      const top = rect.top - scroller.getBoundingClientRect().top + scroller.scrollTop
      scroller.scrollTo({
        top: Math.max(0, top + left.offset),
        behavior: motionSafeScrollBehavior()
      })
    }
  }
  return (
    <div className="markdown-reader-resume">
      <span>
        {t('markdownReader.page.lastRead', 'You were at “{{title}}”', { title: left.title })}
      </span>
      <button type="button" className="markdown-reader-button is-main" onClick={resume}>
        {t('markdownReader.page.continue', 'Continue')}
        <ArrowRight aria-hidden />
      </button>
      <button
        type="button"
        className="markdown-reader-icon-button"
        aria-label={t('markdownReader.page.dismiss', 'No, thanks')}
        onClick={() => setIsDecided(true)}
      >
        <X aria-hidden />
      </button>
    </div>
  )
}
