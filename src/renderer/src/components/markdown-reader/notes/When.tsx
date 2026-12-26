import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import { readerTime } from '../relative-time'

/** When something was written, and whether it was edited after that. */
export function When({
  at,
  isEdited = false
}: {
  at: number
  isEdited?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const now = useNow(60_000)
  return (
    <span className="markdown-reader-when">
      <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString(locale)}>
        {readerTime(at, now, locale, t)}
      </time>
      {isEdited ? ` · ${t('markdownReader.page.edited', 'edited')}` : null}
    </span>
  )
}
