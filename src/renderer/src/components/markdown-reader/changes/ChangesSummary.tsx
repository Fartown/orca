import { useTranslate } from '@/i18n/use-translate'
import { useReaderDocument } from '../reader-document'
import { useReaderSession } from '../reader-session'
import { markSeen, useSeenChanges } from './seen-versions'

/** In the line below the title: how much changed since the document was read here. */
export function ChangesSummary(): React.JSX.Element | null {
  const reader = useReaderDocument()
  return reader ? <Summary {...reader} /> : null
}

function Summary({
  file,
  content
}: Pick<NonNullable<ReturnType<typeof useReaderDocument>>, 'file' | 'content'>) {
  const t = useTranslate()
  const session = useReaderSession()
  const { changes } = useSeenChanges(file, content)
  if (changes.length === 0) {
    return null
  }
  return (
    <>
      <button type="button" onClick={() => session?.update({ shownChange: 0 })}>
        {t('markdownReader.changes.count', '{{count}} changes', {
          count: changes.length,
          defaultValue_one: '{{count}} change'
        })}
      </button>
      <button type="button" onClick={() => void markSeen(file, content)}>
        {t('markdownReader.changes.markRead', 'Mark as read')}
      </button>
    </>
  )
}
