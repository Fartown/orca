import { useEffect, useRef } from 'react'
import {
  updateReaderPreferences,
  useReaderPreferences
} from '@/components/markdown-reader/layout/reader-preferences'
import type { MarkdownTocItem } from '@/components/editor/markdown/navigation/markdown-table-of-contents'
import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownDocument } from '../../../../../../shared/file-listing/file-document'
import { ShareContentsList } from './ShareContentsList'
import { ShareFileTree } from './ShareFileTree'
import { ShareSegmented } from './ShareSegmented'
import { shareShortcut } from './share-shortcut'
import type { ShareDocumentGroup } from './use-share-documents'

/** The headings of the document, and the documents it is read with. With one of them there are no tabs. */
export function ShareNavPanel({
  contents,
  headings,
  activeId,
  counts,
  group,
  current,
  openComments,
  changed,
  onNavigate,
  onOpen,
  onJump
}: {
  contents: readonly MarkdownTocItem[]
  /** The same, not as a tree. */
  headings: readonly MarkdownTocItem[]
  activeId: string | undefined
  counts: ReadonlyMap<string, number>
  group: ShareDocumentGroup | null
  current: string
  openComments: (relativePath: string) => number
  changed: ReadonlySet<string>
  onNavigate: (id: string) => void
  onOpen: (document: MarkdownDocument) => void
  onJump: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { navTab } = useReaderPreferences()
  const list = useRef<HTMLDivElement>(null)
  const hasContents = headings.length > 1
  const hasFiles = group !== null && group.inOrder.length > 1
  const shown = hasContents && hasFiles ? navTab : hasContents ? 'contents' : 'files'
  // Where it is read now is in the middle when the list is opened.
  useEffect(() => {
    if (shown === 'contents') {
      list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' })
    }
  }, [shown])
  const names = {
    contents: t('markdownReader.contents.title', 'Contents'),
    files: t('markdownReader.files.title', 'Files')
  }
  return (
    <>
      {hasContents && hasFiles ? (
        <div className="share-nav-tabs">
          <ShareSegmented
            label={t('markdownReader.nav', 'Contents and files')}
            isTall
            value={navTab}
            options={[
              { value: 'contents', label: names.contents },
              { value: 'files', label: names.files }
            ]}
            onChange={(next) => updateReaderPreferences({ navTab: next })}
          />
        </div>
      ) : (
        <header className="share-nav-header">
          <h2>{names[shown]}</h2>
          <span>
            {hasContents
              ? `${Math.max(1, headings.findIndex(({ id }) => id === activeId) + 1)} / ${headings.length}`
              : group?.inOrder.length}
          </span>
        </header>
      )}
      <div className="share-nav-list">
        {/* Kept while the files are shown, so that what is folded stays folded. */}
        <div ref={list} hidden={shown !== 'contents'}>
          <ShareContentsList
            contents={contents}
            activeId={activeId}
            counts={counts}
            onNavigate={onNavigate}
          />
        </div>
        {shown === 'files' && group ? (
          <ShareFileTree
            group={group}
            current={current}
            openComments={openComments}
            changed={changed}
            jumpKeys={shareShortcut('K')}
            onOpen={onOpen}
            onSearch={onJump}
          />
        ) : null}
      </div>
    </>
  )
}
