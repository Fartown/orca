import { useTranslate } from '@/i18n/use-translate'
import { CommentIcon } from './CommentIcon'

/** At the end of a row: how many comments wait on what it is for. */
export function OpenNoteCount({ count }: { count: number }): React.JSX.Element | null {
  const t = useTranslate()
  return count > 0 ? (
    <span
      className="markdown-reader-count"
      title={t('markdownReader.openNotes', '{{count}} open comments', {
        count,
        defaultValue_one: '{{count}} open comment'
      })}
    >
      <CommentIcon aria-hidden />
      {count}
    </span>
  ) : null
}
