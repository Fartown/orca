import { useMemo } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { appStoreActions } from '@/store/actions'
import {
  MARKDOWN_TOC_PANEL_MIN_WIDTH,
  computeMaxMarkdownTocPanelWidth
} from '../../../../../shared/editor/markdown/markdown-toc-panel-width'
import type { MarkdownTocItem } from '../../editor/markdown/navigation/markdown-table-of-contents'
import { ContentsPanel } from '../contents/ContentsPanel'
import { flatHeadings } from '../contents/flat-headings'
import { FilesPanel } from '../documents/FilesPanel'
import { useReaderDocument } from '../reader-document'
import type { ReaderView } from '../reader-session'
import { updateReaderPreferences, useReaderPreferences, type NavTab } from './reader-preferences'

export function NavPanel({
  view,
  contents,
  reading,
  hasFiles,
  documentKey,
  workspaceName,
  openNotes,
  changed,
  width,
  pane,
  isOver,
  isLeaving,
  isSliding,
  onHeading,
  onJumpToFile
}: {
  view: ReaderView | null
  /** Without the title of the document; null until they are known. */
  contents: MarkdownTocItem[] | null
  reading: string | undefined
  hasFiles: boolean
  documentKey: string
  workspaceName: string
  openNotes: ReadonlyMap<string, number>
  changed: ReadonlySet<string>
  width: number
  pane: number
  /** On top of the text rather than beside it. */
  isOver: boolean
  /** Closed, and on its way out. */
  isLeaving: boolean
  isSliding: boolean
  onHeading: (id: string) => void
  onJumpToFile: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const reader = useReaderDocument()
  const { navTab } = useReaderPreferences()
  const { containerRef, onResizeStart } = useSidebarResize<HTMLElement>({
    isOpen: true,
    width,
    minWidth: MARKDOWN_TOC_PANEL_MIN_WIDTH,
    maxWidth: computeMaxMarkdownTocPanelWidth(pane),
    deltaSign: 1,
    setWidth: appStoreActions.setMarkdownTocPanelWidth
  })
  const headings = useMemo(() => flatHeadings(contents ?? []), [contents])
  const hasContents = contents === null || headings.length > 1
  const tab: NavTab = hasContents && hasFiles ? navTab : hasContents ? 'contents' : 'files'
  const names = {
    contents: t('markdownReader.contents.title', 'Contents'),
    files: t('markdownReader.files.title', 'Files')
  }
  const at =
    Math.max(
      0,
      headings.findIndex(({ id }) => id === reading)
    ) + 1
  return (
    <aside
      ref={containerRef}
      className={cn('markdown-reader-panel is-nav', isOver && 'is-over', isSliding && 'is-sliding')}
      inert={isLeaving}
      aria-label={t('markdownReader.nav', 'Contents and files')}
    >
      {hasContents && hasFiles ? (
        <div className="markdown-reader-tabs is-first">
          <ToggleGroup
            type="single"
            size="sm"
            variant="segmented-pill"
            value={tab}
            onValueChange={(next) => {
              if (next === 'contents' || next === 'files') {
                updateReaderPreferences({ navTab: next })
              }
            }}
          >
            <ToggleGroupItem value="contents">{names.contents}</ToggleGroupItem>
            <ToggleGroupItem value="files">{names.files}</ToggleGroupItem>
          </ToggleGroup>
        </div>
      ) : (
        <div className="markdown-reader-panel-header">
          <h2>{names[tab]}</h2>
          {tab === 'files' ? (
            <small>{reader?.group.inOrder.length}</small>
          ) : headings.length > 0 ? (
            <small>
              {at} / {headings.length}
            </small>
          ) : null}
        </div>
      )}
      <div className="markdown-reader-panel-body">
        {tab === 'files' ? (
          <FilesPanel
            workspaceName={workspaceName}
            openNotes={openNotes}
            changed={changed}
            onJump={onJumpToFile}
          />
        ) : view && contents ? (
          <ContentsPanel
            key={documentKey}
            view={view}
            contents={contents}
            reading={reading}
            documentKey={documentKey}
            onNavigate={onHeading}
          />
        ) : null}
      </div>
      <div className="markdown-reader-resize" onMouseDown={onResizeStart} aria-hidden />
    </aside>
  )
}
