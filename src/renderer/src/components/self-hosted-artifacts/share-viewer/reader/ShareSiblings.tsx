import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownDocument } from '../../../../../../shared/file-listing/file-document'
import { shareDocumentHref, type ShareDocumentGroup } from './use-share-documents'

/** At the end of a document: the ones before and after it in the list. */
export function ShareSiblings({
  group,
  current,
  onOpen
}: {
  group: ShareDocumentGroup | null
  current: string
  onOpen: (document: MarkdownDocument) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const at = group?.inOrder.findIndex(({ relativePath }) => relativePath === current) ?? -1
  const previous = at === -1 ? undefined : group?.inOrder[at - 1]
  const next = at === -1 ? undefined : group?.inOrder[at + 1]
  if (!previous && !next) {
    return null
  }
  const link = (
    label: string,
    document: MarkdownDocument | undefined,
    className?: string
  ): React.JSX.Element | null =>
    document ? (
      <a
        href={shareDocumentHref(document.relativePath)}
        className={className}
        title={document.relativePath}
        onClick={(event) => {
          if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
            event.preventDefault()
            onOpen(document)
          }
        }}
      >
        <span>{label}</span>
        <strong>{group?.byPath.get(document.relativePath)?.title ?? document.name}</strong>
      </a>
    ) : null
  return (
    <nav
      className="share-siblings"
      aria-label={t('markdownReader.siblings', 'Previous and next document')}
      data-orca-export-hide="true"
      data-share-comment-chrome=""
    >
      {link(t('markdownReader.previous', 'Previous'), previous)}
      {link(t('markdownReader.next', 'Next'), next, 'is-next')}
    </nav>
  )
}
