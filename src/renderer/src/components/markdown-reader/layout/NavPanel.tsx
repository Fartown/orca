import { PanelLeftClose, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useSidebarResize } from '@/hooks/useSidebarResize'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { appStoreActions } from '@/store/actions'
import {
  MARKDOWN_TOC_PANEL_MIN_WIDTH,
  computeMaxMarkdownTocPanelWidth
} from '../../../../../shared/editor/markdown/markdown-toc-panel-width'
import { ContentsPanel } from '../contents/ContentsPanel'
import { FilesPanel } from '../documents/FilesPanel'
import { useReaderDocument } from '../reader-document'
import type { ReaderView } from '../reader-session'
import { updateReaderPreferences, useReaderPreferences, type NavTab } from './reader-preferences'

export function NavPanel({
  view,
  documentKey,
  workspaceName,
  openNotes,
  changed,
  width,
  pane,
  isOver,
  onHeading,
  onJump,
  onClose
}: {
  view: ReaderView | null
  documentKey: string
  workspaceName: string
  openNotes: ReadonlyMap<string, number>
  changed: ReadonlySet<string>
  width: number
  pane: number
  /** On top of the text rather than beside it. */
  isOver: boolean
  onHeading: (id: string) => void
  onJump: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const reader = useReaderDocument()
  const { navTab } = useReaderPreferences()
  const shortcut = useShortcutKeyDetails('editor.markdownGoTo')
  const { containerRef, onResizeStart } = useSidebarResize<HTMLElement>({
    isOpen: true,
    width,
    minWidth: MARKDOWN_TOC_PANEL_MIN_WIDTH,
    maxWidth: computeMaxMarkdownTocPanelWidth(pane),
    deltaSign: 1,
    setWidth: appStoreActions.setMarkdownTocPanelWidth
  })
  const hasFiles =
    reader !== null &&
    (reader.group.inOrder.length > 1 || reader.group.folder !== reader.group.ownFolder)
  const tab: NavTab = hasFiles ? navTab : 'contents'
  return (
    <aside
      ref={containerRef}
      className={cn('markdown-reader-panel is-nav', isOver && 'is-over')}
      aria-label={t('markdownReader.nav', 'Contents and files')}
    >
      <div className="markdown-reader-panel-header">
        {hasFiles ? (
          <div className="markdown-reader-tabs">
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
              <ToggleGroupItem value="contents">
                {t('markdownReader.contents.title', 'Contents')}
              </ToggleGroupItem>
              <ToggleGroupItem value="files">
                {t('markdownReader.files.title', 'Files')}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        ) : (
          <span className="markdown-reader-panel-title">
            {t('markdownReader.contents.title', 'Contents')}
          </span>
        )}
        <Button
          variant="ghost-muted"
          size="icon-xs"
          className="ml-auto"
          aria-label={t('markdownReader.closeNav', 'Hide contents')}
          title={t('markdownReader.closeNav', 'Hide contents')}
          onClick={onClose}
        >
          <PanelLeftClose />
        </Button>
      </div>
      <button type="button" className="markdown-reader-jump" onClick={onJump}>
        <Search className="size-3.5" aria-hidden />
        <span>{t('markdownReader.jump.open', 'Go to…')}</span>
        {shortcut.keys.length > 0 ? (
          <ShortcutKeyCombo
            keys={shortcut.keys}
            doubleTap={shortcut.doubleTap}
            size="compact"
            className="ml-auto"
          />
        ) : null}
      </button>
      <div className="markdown-reader-panel-body">
        {tab === 'files' ? (
          <FilesPanel workspaceName={workspaceName} openNotes={openNotes} changed={changed} />
        ) : view ? (
          <ContentsPanel
            key={documentKey}
            view={view}
            documentKey={documentKey}
            onNavigate={onHeading}
          />
        ) : null}
      </div>
      <div className="markdown-reader-resize" onMouseDown={onResizeStart} aria-hidden />
    </aside>
  )
}
