import { useMemo } from 'react'
import { documentProperties } from '@/components/markdown-reader/document-info/document-properties'
import { readingStats } from '@/components/markdown-reader/document-info/reading-stats'
import { readerTime } from '@/components/markdown-reader/relative-time'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'

/** Below the title: what is known about the document. */
export function ShareDocumentHead({
  fileName,
  markdown,
  modifiedAt,
  comments,
  changes,
  isComparing,
  compareBar,
  arePropertiesOpen,
  onPropertiesToggle,
  onComments,
  onCompare
}: {
  /** Empty when the title is the name of the file. */
  fileName: string
  markdown: string
  modifiedAt: number | null
  comments: number
  changes: number
  isComparing: boolean
  compareBar: React.ReactNode
  /** Kept outside: once the text is there, this moves into it and is made anew. */
  arePropertiesOpen: boolean
  onPropertiesToggle: (isOpen: boolean) => void
  onComments: () => void
  onCompare: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const now = useNow(60_000)
  const { words, minutes } = useMemo(() => readingStats(markdown), [markdown])
  const properties = useMemo(() => documentProperties(markdown), [markdown])
  const count = properties?.entries?.length
  return (
    <>
      <div className="share-meta" data-orca-export-hide="true" data-share-comment-chrome="">
        {fileName ? <span className="is-file">{fileName}</span> : null}
        <span className="is-words">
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
              when: readerTime(modifiedAt, now, locale, t)
            })}
          </span>
        )}
        {comments > 0 ? (
          <button type="button" className="is-comments" onClick={onComments}>
            {t('markdownReader.info.notes', '{{count}} comments', {
              count: comments,
              defaultValue_one: '{{count}} comment'
            })}
          </button>
        ) : null}
        {changes > 0 ? (
          <button
            type="button"
            className="share-changes"
            aria-pressed={isComparing}
            title={t('markdownReader.changes.show', 'Show what changed since you read it')}
            onClick={onCompare}
          >
            {isComparing
              ? t('markdownReader.changes.comparingNow', 'Comparing')
              : t('markdownReader.changes.count', '{{count}} changes', {
                  count: changes,
                  defaultValue_one: '{{count}} change'
                })}
          </button>
        ) : null}
      </div>
      {compareBar}
      {properties ? (
        <details
          className="share-properties"
          data-orca-export-hide="true"
          data-share-comment-chrome=""
          open={arePropertiesOpen}
          onToggle={(event) => onPropertiesToggle(event.currentTarget.open)}
        >
          <summary>
            {count === undefined
              ? t('markdownReader.info.properties', 'Properties')
              : t('markdownReader.info.propertiesCount', 'Properties ({{count}})', { count })}
          </summary>
          {properties.entries ? (
            <dl>
              {properties.entries.map(([name, value]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <code>{properties.source}</code>
          )}
        </details>
      ) : null}
    </>
  )
}
