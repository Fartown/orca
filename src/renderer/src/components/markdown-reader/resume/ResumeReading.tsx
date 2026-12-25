import { useEffect, useRef, useState } from 'react'
import { BookOpen, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  readFileViewPreference,
  writeFileViewPreference
} from '../../editor/view-mode/file-view-preference-storage'
import { seenKey } from '../changes/seen-versions'
import { flatHeadings } from '../contents/ContentsPanel'
import { onReading } from '../contents/use-active-heading'
import type { ReaderDocument } from '../reader-document'
import type { ReaderView } from '../reader-session'

const STORAGE_KEY = 'orca.markdownReader.places'
/** From here on a document is read. */
const READ = 0.97
/** Shorter ones, in windows, are found again without help. */
const LONG = 3
const SAVE_AFTER_MS = 400

type Place = { id: string; title: string }

function placeFrom(value: unknown): Place | null {
  return typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    'title' in value &&
    typeof value.id === 'string' &&
    typeof value.title === 'string'
    ? { id: value.id, title: value.title }
    : null
}

/** Offers the section that a long document was left at, until the reader is a window further. */
export function ResumeReading({
  view,
  file
}: {
  view: ReaderView
  file: ReaderDocument['file']
}): React.JSX.Element | null {
  const t = useTranslate()
  const key = seenKey(file)
  const [offered, setOffered] = useState(() => placeFrom(readFileViewPreference(STORAGE_KEY, key)))
  const isDecided = useRef(false)
  const { contents, scroller } = view

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = onReading(view, () => {
      const { scrollTop, scrollHeight, clientHeight } = scroller
      const isLong = scrollHeight > clientHeight * LONG
      // A tab that comes back where it was has nothing to offer.
      if (!isDecided.current && isLong) {
        isDecided.current = true
        if (scrollTop > clientHeight / 2) {
          setOffered(null)
        }
      }
      if (scrollTop <= clientHeight || !isLong) {
        return
      }
      setOffered(null)
      clearTimeout(timer)
      timer = setTimeout(() => {
        const isRead = (scrollTop + clientHeight) / scrollHeight >= READ
        const id = isRead ? undefined : view.headingAt(scroller.getBoundingClientRect().top + 96)
        const heading = flatHeadings(contents).find((item) => item.id === id)
        writeFileViewPreference(
          STORAGE_KEY,
          key,
          heading ? ({ id: heading.id, title: heading.title } satisfies Place) : null
        )
      }, SAVE_AFTER_MS)
    })
    return () => {
      clearTimeout(timer)
      stop()
    }
  }, [view, scroller, contents, key])

  if (!offered || !flatHeadings(contents).some(({ id }) => id === offered.id)) {
    return null
  }
  return (
    <div className="markdown-reader-resume">
      <BookOpen className="size-3.5 shrink-0" aria-hidden />
      <button
        type="button"
        onClick={() => {
          setOffered(null)
          view.goToHeading(offered.id)
        }}
      >
        {t('markdownReader.resume', 'Continue from “{{title}}”', { title: offered.title })}
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={t('common.close', 'Close')}
        onClick={() => setOffered(null)}
      >
        <X />
      </Button>
    </div>
  )
}
