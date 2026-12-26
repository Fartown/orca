import { ArrowRight, X } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import type { SharePlace } from './use-share-place'

/** Offers the section that the document was left at. */
export function ShareResume({
  lastRead
}: {
  lastRead: NonNullable<SharePlace['lastRead']>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="share-hint">
      <span>
        {t('markdownReader.page.lastRead', 'You were at “{{title}}”', { title: lastRead.title })}
      </span>
      <button type="button" className="share-button is-main" onClick={lastRead.resume}>
        {t('markdownReader.page.continue', 'Continue')}
        <ArrowRight aria-hidden />
      </button>
      <button
        type="button"
        className="share-icon-button"
        aria-label={t('markdownReader.page.dismiss', 'No, thanks')}
        onClick={lastRead.dismiss}
      >
        <X aria-hidden />
      </button>
    </div>
  )
}
