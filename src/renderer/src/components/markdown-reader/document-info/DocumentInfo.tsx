import { useDeferredValue, useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { formatUiRelativeTime } from '@/i18n/relative-time-format'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { isOpenNote } from '../../../../../shared/markdown-reader/note-thread'
import { ChangesSummary } from '../changes/ChangesSummary'
import { useReaderDocument, type ReaderDocument } from '../reader-document'
import { useReaderSession, useReaderSnapshot } from '../reader-session'
import { documentProperties } from './document-properties'
import { readingStats } from './reading-stats'
import { useModifiedAt } from './use-modified-at'

/** The line below the title of a document, in a reader. */
export function DocumentInfo(): React.JSX.Element | null {
  const reader = useReaderDocument()
  return reader ? <Info reader={reader} /> : null
}

function Info({ reader: { file, content, kind } }: { reader: ReaderDocument }): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const now = useNow(60_000)
  const session = useReaderSession()
  const notes = useReaderSnapshot(({ view }) => view?.notes ?? null)
  const [isOpen, setIsOpen] = useState(false)
  // Counting a long document waits until the typing does not need the time.
  const settled = useDeferredValue(content)
  const { words, minutes } = useMemo(() => readingStats(settled), [settled])
  const properties = useMemo(() => documentProperties(settled), [settled])
  const modifiedAt = useModifiedAt(file, settled)
  const waiting = notes?.notes.filter(isOpenNote) ?? []
  const count = properties?.entries?.length
  return (
    <div className="markdown-reader-info" data-orca-export-hide="true" translate="no">
      <div className="markdown-reader-info-line">
        <span>
          {t('markdownReader.info.words', '{{formatted}} words', {
            count: words,
            defaultValue_one: '{{formatted}} word',
            formatted: words.toLocaleString(locale)
          })}
        </span>
        <span>{t('markdownReader.info.minutes', 'about {{count}} min', { count: minutes })}</span>
        {modifiedAt === null ? null : (
          <span title={new Date(modifiedAt).toLocaleString(locale)}>
            {t('markdownReader.info.updated', 'updated {{when}}', {
              when: formatUiRelativeTime(modifiedAt - Math.max(now, modifiedAt), locale)
            })}
          </span>
        )}
        {waiting.length > 0 ? (
          <button type="button" onClick={() => session?.showNote(waiting[0]!.id)}>
            {t('markdownReader.info.notes', '{{count}} comments', {
              count: waiting.length,
              defaultValue_one: '{{count}} comment'
            })}
          </button>
        ) : null}
        {kind === 'preview' ? <ChangesSummary /> : null}
        {properties ? (
          <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
            <ChevronRight className={cn('size-3', isOpen && 'rotate-90')} aria-hidden />
            {count === undefined
              ? t('markdownReader.info.properties', 'Properties')
              : t('markdownReader.info.propertiesCount', 'Properties ({{count}})', { count })}
          </button>
        ) : null}
      </div>
      {properties && isOpen ? (
        properties.entries ? (
          <dl className="markdown-reader-properties">
            {properties.entries.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <pre className="markdown-reader-properties scrollbar-editor">{properties.source}</pre>
        )
      ) : null}
    </div>
  )
}
