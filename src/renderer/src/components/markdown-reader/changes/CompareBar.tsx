import { ChevronDown, ChevronUp } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import './compare-bar.css'

/** Above the text while what changed is shown in it. */
export function CompareBar({
  at,
  changes,
  added,
  removed,
  isTooLong,
  onStep,
  onMarkRead,
  onClose
}: {
  at: number
  changes: number
  added: number
  removed: number
  isTooLong?: boolean
  onStep: (at: number) => void
  onMarkRead: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="toolbar"
      className="markdown-reader-compare"
      aria-label={t('markdownReader.changes.title', 'What changed')}
      data-orca-export-hide="true"
      data-share-comment-chrome=""
    >
      <strong>{t('markdownReader.changes.comparing', 'Compared with what you read last')}</strong>
      {isTooLong ? (
        <span>
          {t(
            'markdownReader.changes.tooLong',
            'This document is too long to keep what was there before.'
          )}
        </span>
      ) : null}
      {added > 0 ? (
        <span className="is-added">
          {t('markdownReader.changes.added', '{{count}} added', { count: added })}
        </span>
      ) : null}
      {removed > 0 ? (
        <span>{t('markdownReader.changes.removed', '{{count}} removed', { count: removed })}</span>
      ) : null}
      <div>
        <button
          type="button"
          aria-label={t('markdownReader.changes.previous', 'Previous change')}
          title={t('markdownReader.changes.previous', 'Previous change')}
          onClick={() => onStep((at - 1 + changes) % changes)}
        >
          <ChevronUp aria-hidden />
        </button>
        <small>
          {at + 1} / {changes}
        </small>
        <button
          type="button"
          aria-label={t('markdownReader.changes.next', 'Next change')}
          title={t('markdownReader.changes.next', 'Next change')}
          onClick={() => onStep((at + 1) % changes)}
        >
          <ChevronDown aria-hidden />
        </button>
      </div>
      <button
        type="button"
        title={t(
          'markdownReader.changes.markReadHint',
          'Take the document as it is now, and mark these changes no more'
        )}
        onClick={onMarkRead}
      >
        {t('markdownReader.changes.markRead', 'Mark as read')}
      </button>
      <button type="button" className="is-close" onClick={onClose}>
        {t('markdownReader.changes.stop', 'Stop comparing')}
      </button>
    </div>
  )
}
