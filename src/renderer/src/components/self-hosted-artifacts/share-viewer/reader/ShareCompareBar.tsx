import { ChevronDown, ChevronUp } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

/** Above the text while what changed is shown in it. */
export function ShareCompareBar({
  at,
  changes,
  added,
  removed,
  onStep,
  onMarkRead,
  onClose
}: {
  at: number
  changes: number
  added: number
  removed: number
  onStep: (at: number) => void
  onMarkRead: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="toolbar"
      className="share-compare"
      aria-label={t('markdownReader.changes.title', 'What changed')}
      data-orca-export-hide="true"
      data-share-comment-chrome=""
    >
      <strong>{t('markdownReader.page.comparing', 'Compared with what you read last')}</strong>
      {added > 0 ? (
        <span className="is-added">
          {t('markdownReader.page.added', '{{count}} added', { count: added })}
        </span>
      ) : null}
      {removed > 0 ? (
        <span>{t('markdownReader.page.removed', '{{count}} removed', { count: removed })}</span>
      ) : null}
      <div>
        <button
          type="button"
          className="share-icon-button"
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
          className="share-icon-button"
          aria-label={t('markdownReader.changes.next', 'Next change')}
          title={t('markdownReader.changes.next', 'Next change')}
          onClick={() => onStep((at + 1) % changes)}
        >
          <ChevronDown aria-hidden />
        </button>
      </div>
      <button type="button" className="share-button" onClick={onMarkRead}>
        {t('markdownReader.changes.markRead', 'Mark as read')}
      </button>
      <button type="button" className="share-button is-filled" onClick={onClose}>
        {t('markdownReader.page.stopComparing', 'Stop comparing')}
      </button>
    </div>
  )
}
