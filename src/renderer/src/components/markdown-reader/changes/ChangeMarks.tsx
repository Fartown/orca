import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { diffWordsWithSpace } from 'diff'
import { Button } from '@/components/ui/button'
import { motionSafeScrollBehavior } from '@/hooks/theme/usePrefersReducedMotion'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { onReading } from '../contents/use-active-heading'
import { useReaderDocument, type ReaderDocument } from '../reader-document'
import { useReaderSession, useReaderSnapshot } from '../reader-session'
import type { DocumentChange } from './document-blocks'
import { markSeen } from './seen-versions'
import { useDocumentChanges } from './use-document-changes'

type Bar = { key: string; top: number; height: number } | null

/** The blocks on the lines of a change; one that was only taken out is at the block that follows it. */
function blocksOn(body: HTMLElement, { startLine, endLine }: DocumentChange): HTMLElement[] {
  const blocks = Array.from(body.querySelectorAll<HTMLElement>('[data-source-line]')).filter(
    ({ dataset }) =>
      Number(dataset.sourceLine) <= endLine && Number(dataset.sourceEndLine) >= startLine
  )
  // The items of a list, not the list that has them.
  return blocks.filter((block) => !blocks.some((other) => other !== block && block.contains(other)))
}

/** On the left of a text that is too long to show changes in it: a line along them, and what was there before. */
export function ChangeMarks(): React.JSX.Element | null {
  const reader = useReaderDocument()
  return reader ? <Beside {...reader} /> : null
}

type Document = Pick<ReaderDocument, 'file' | 'content'>

function Beside({ file, content }: Document) {
  const { changes, before, isInText } = useDocumentChanges({ file, content })
  return isInText || changes.length === 0 ? null : (
    <Marks file={file} content={content} changes={changes} isWhole={before !== null} />
  )
}

function Marks({
  file,
  content,
  changes,
  isWhole
}: Document & { changes: DocumentChange[]; isWhole: boolean }) {
  const t = useTranslate()
  const session = useReaderSession()
  const view = useReaderSnapshot((snapshot) => snapshot.view)
  const shown = useReaderSnapshot((snapshot) => snapshot.shownChange)
  const [bars, setBars] = useState<Bar[]>([])
  const scrolled = useRef<string | null>(null)
  useEffect(() => {
    if (!view) {
      return
    }
    return onReading(view, () => {
      const { scroller, body } = view
      const down = scroller.scrollTop - scroller.getBoundingClientRect().top
      const next = changes.map((change): Bar => {
        const rects = blocksOn(body, change)
          .map((block) => block.getBoundingClientRect())
          .filter(({ height }) => height > 0)
        if (rects.length === 0) {
          return null
        }
        const top = Math.min(...rects.map((rect) => rect.top))
        const bottom = Math.max(...rects.map((rect) => rect.bottom))
        return {
          key: `${change.startLine}:${change.endLine}`,
          top: top + down,
          height: change.after === '' ? 0 : bottom - top
        }
      })
      setBars((prior) => (JSON.stringify(prior) === JSON.stringify(next) ? prior : next))
    })
  }, [view, changes])

  const change = shown === null ? undefined : changes[shown]
  const bar = shown === null ? undefined : bars[shown]
  const step = change && `${shown}:${change.startLine}`
  useEffect(() => {
    if (!view || !step) {
      scrolled.current = null
    } else if (bar && scrolled.current !== step) {
      scrolled.current = step
      view.scroller.scrollTo({
        top: Math.max(0, bar.top - view.scroller.clientHeight / 3),
        behavior: motionSafeScrollBehavior()
      })
    }
  }, [view, bar, step])
  const show = (next: number | null): void => session?.update({ shownChange: next })
  return (
    <div className="markdown-reader-changes" data-orca-export-hide="true">
      {bars.map((one, index) =>
        one ? (
          <button
            key={one.key}
            type="button"
            className={
              changes[index]?.after === ''
                ? 'markdown-reader-change is-removed'
                : 'markdown-reader-change'
            }
            style={{ top: one.top, height: Math.max(one.height, 6) }}
            aria-label={t('markdownReader.changes.show', 'Show what changed here')}
            title={t('markdownReader.changes.show', 'Show what changed here')}
            onClick={() => show(shown === index ? null : index)}
          />
        ) : null
      )}
      {change && bar && shown !== null ? (
        <section
          className="markdown-reader-change-card"
          style={{ top: bar.top + bar.height + 8 }}
          aria-label={t('markdownReader.changes.title', 'What changed')}
        >
          <header>
            <span className="tabular-nums">
              {t('markdownReader.changes.position', 'Change {{at}} of {{count}}', {
                at: shown + 1,
                count: changes.length
              })}
            </span>
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() => {
                show(null)
                void markSeen(file, content)
              }}
            >
              {t('markdownReader.changes.markRead', 'Mark as read')}
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={shown === 0}
              aria-label={t('markdownReader.changes.previous', 'Previous change')}
              onClick={() => show(shown - 1)}
            >
              <ChevronUp />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={shown === changes.length - 1}
              aria-label={t('markdownReader.changes.next', 'Next change')}
              onClick={() => show(shown + 1)}
            >
              <ChevronDown />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('common.close', 'Close')}
              onClick={() => show(null)}
            >
              <X />
            </Button>
          </header>
          {isWhole ? (
            <Compared {...change} />
          ) : (
            <p className="text-muted-foreground">
              {t(
                'markdownReader.changes.tooLong',
                'This document is too long to keep what was there before.'
              )}
            </p>
          )}
        </section>
      ) : null}
    </div>
  )
}

function wordChanges(before: string, after: string, locale: string) {
  // Words of languages without spaces are only found by the segmenter.
  const intlSegmenter = new Intl.Segmenter(locale, { granularity: 'word' })
  let end = 0
  return diffWordsWithSpace(before, after, { intlSegmenter }).map((part) => {
    end += part.value.length
    return { ...part, end }
  })
}

function Compared({ before, after }: DocumentChange): React.JSX.Element {
  const locale = useIntlLocale()
  const parts = useMemo(() => wordChanges(before, after, locale), [before, after, locale])
  return (
    <div className="markdown-reader-compared scrollbar-editor">
      {parts.map(({ value, added, removed, end }) =>
        removed ? <del key={end}>{value}</del> : added ? <ins key={end}>{value}</ins> : value
      )}
    </div>
  )
}
