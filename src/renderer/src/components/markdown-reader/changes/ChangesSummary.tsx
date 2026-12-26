import { useTranslate } from '@/i18n/use-translate'
import { useReaderDocument, type ReaderDocument } from '../reader-document'
import { useReaderSession, useReaderSnapshot } from '../reader-session'
import { markSeen } from './seen-versions'
import { useDocumentChanges } from './use-document-changes'

/** In the line below the title: how much changed since the document was read here. */
export function ChangesSummary(): React.JSX.Element | null {
  const reader = useReaderDocument()
  return reader ? <Summary {...reader} /> : null
}

function Summary({ file, content }: Pick<ReaderDocument, 'file' | 'content'>) {
  const t = useTranslate()
  const session = useReaderSession()
  const { changes, isInText } = useDocumentChanges({ file, content })
  const compared = useReaderSnapshot((snapshot) => snapshot.compared)
  const isShown = useReaderSnapshot(({ shownChange }) => shownChange !== null)
  const isComparing = isShown && isInText
  const count = isInText ? (compared?.changes ?? 0) : changes.length
  if (count === 0) {
    return null
  }
  return (
    <>
      <button
        type="button"
        className="markdown-reader-info-changes"
        aria-pressed={isShown}
        title={
          isComparing
            ? t('markdownReader.changes.back', 'Back to reading')
            : t('markdownReader.changes.show', 'Show what changed since you read it')
        }
        onClick={() => session?.update({ shownChange: isShown ? null : 0 })}
      >
        {isComparing
          ? t('markdownReader.changes.comparingNow', 'Comparing')
          : t('markdownReader.changes.count', '{{count}} changes', {
              count,
              defaultValue_one: '{{count}} change'
            })}
      </button>
      {isInText ? null : (
        <button type="button" onClick={() => void markSeen(file, content)}>
          {t('markdownReader.changes.markRead', 'Mark as read')}
        </button>
      )}
    </>
  )
}
