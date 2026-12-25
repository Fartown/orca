import { useEffect, useRef } from 'react'
import { ChevronRight, FileText, Folder, Search } from 'lucide-react'
import type { DocumentFolder } from '@/components/markdown-reader/documents/document-group'
import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownDocument } from '../../../../../../shared/file-listing/file-document'
import { OpenComments } from './ShareContentsList'
import { shareDocumentHref, type ShareDocumentGroup } from './use-share-documents'

/** Of more, only the folders on the way to the document that is read start open. */
const SHOW_ALL = 40

export function ShareFileTree({
  group,
  current,
  openComments,
  changed,
  jumpKeys,
  onOpen,
  onSearch
}: {
  group: ShareDocumentGroup
  current: string
  openComments: (relativePath: string) => number
  changed: ReadonlySet<string>
  jumpKeys: string
  onOpen: (document: MarkdownDocument) => void
  onSearch: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const currentRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    // In braces: the browser may answer with a promise, which React would take for a cleanup.
    currentRef.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  const hasFolders = group.tree.folders.length > 0
  const indent = (depth: number): React.CSSProperties => ({ paddingLeft: 6 + depth * 16 })

  const documentRow = (document: MarkdownDocument, depth: number): React.JSX.Element => {
    const { relativePath, name } = document
    const isCurrent = relativePath === current
    return (
      <li key={relativePath}>
        <a
          ref={isCurrent ? currentRef : undefined}
          href={shareDocumentHref(relativePath)}
          className="share-file-row"
          style={indent(depth)}
          title={relativePath}
          aria-current={isCurrent ? 'page' : undefined}
          onClick={(event) => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey) {
              event.preventDefault()
              if (!isCurrent) {
                onOpen(document)
              }
            }
          }}
        >
          {hasFolders ? <span className="share-file-indent" aria-hidden /> : null}
          <FileText aria-hidden />
          <span className="share-file-name">{name}</span>
          {!isCurrent && changed.has(relativePath) ? (
            <span
              className="share-file-changed"
              role="img"
              aria-label={t('markdownReader.files.changed', 'Changed since you read it')}
              title={t('markdownReader.files.changed', 'Changed since you read it')}
            />
          ) : null}
          <OpenComments count={openComments(relativePath)} />
        </a>
      </li>
    )
  }
  const rows = ({ documents, folders }: DocumentFolder, depth: number): React.JSX.Element => (
    <ul className="share-rows">
      {documents.map((document) => documentRow(document, depth))}
      {folders.map((folder) => (
        <li key={folder.path}>
          <details open={group.tree.total <= SHOW_ALL || current.startsWith(`${folder.path}/`)}>
            <summary className="share-file-row" style={indent(depth)} title={folder.path}>
              <ChevronRight aria-hidden />
              <Folder aria-hidden />
              <span className="share-file-name">{folder.name}</span>
              <span className="share-file-total">{folder.total}</span>
            </summary>
            {rows(folder, depth + 1)}
          </details>
        </li>
      ))}
    </ul>
  )
  return (
    <>
      <button type="button" className="share-file-search" onClick={onSearch}>
        <Search aria-hidden />
        {t('markdownReader.page.jumpToFile', 'Go to a file…')}
        <kbd>{jumpKeys}</kbd>
      </button>
      {group.name ? (
        <p className="share-file-group">
          <span>{group.name}</span>
          {t('markdownReader.page.documents', '{{count}} documents', {
            count: group.tree.total,
            defaultValue_one: '{{count}} document'
          })}
        </p>
      ) : null}
      {rows(group.tree, 0)}
    </>
  )
}
