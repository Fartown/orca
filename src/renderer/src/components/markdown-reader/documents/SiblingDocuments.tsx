import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useReaderDocument } from '../reader-document'

/** At the end of a document: the ones before and after it in the list. */
export function SiblingDocuments(): React.JSX.Element | null {
  const t = useTranslate()
  const reader = useReaderDocument()
  if (!reader) {
    return null
  }
  const { file, group, open } = reader
  const at = group.inOrder.findIndex(({ relativePath }) => relativePath === file.relativePath)
  const previous = at === -1 ? undefined : group.inOrder[at - 1]
  const next = at === -1 ? undefined : group.inOrder[at + 1]
  if (!previous && !next) {
    return null
  }
  return (
    <nav
      className="markdown-reader-siblings"
      data-orca-export-hide="true"
      aria-label={t('markdownReader.siblings', 'Previous and next document')}
    >
      {previous ? (
        <button type="button" title={previous.relativePath} onClick={() => open(previous, 'here')}>
          <span>
            <ArrowLeft className="size-3" aria-hidden />
            {t('markdownReader.previous', 'Previous')}
          </span>
          <strong>{previous.name}</strong>
        </button>
      ) : (
        <span />
      )}
      {next ? (
        <button
          type="button"
          className="is-next"
          title={next.relativePath}
          onClick={() => open(next, 'here')}
        >
          <span>
            {t('markdownReader.next', 'Next')}
            <ArrowRight className="size-3" aria-hidden />
          </span>
          <strong>{next.name}</strong>
        </button>
      ) : null}
    </nav>
  )
}
