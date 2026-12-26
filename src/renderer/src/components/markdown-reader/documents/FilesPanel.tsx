import { Fragment, useMemo, useState } from 'react'
import { ChevronRight, FileText, Folder, LocateFixed, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { appStoreActions } from '@/store/actions'
import type { MarkdownDocument } from '../../../../../shared/file-listing/file-document'
import { PanelList, type ListPlace } from '../layout/PanelList'
import { OpenNoteCount } from '../notes/OpenNoteCount'
import { useReaderDocument } from '../reader-document'
import { parentFolder, type DocumentFolder } from './document-group'
import { isFolderOnly } from './folder-documents'
import type { OpenPlace } from './open-reader-document'

type Row =
  | { kind: 'folder'; folder: DocumentFolder; depth: number; isOpen: boolean }
  | { kind: 'document'; document: MarkdownDocument; depth: number }

/** Up to this many are all shown; of more, only the folders on the way to the one that is read. */
const SHOW_ALL = 40
/** And the space below it. */
const ROW_HEIGHT = 33

/** What the reader folded or unfolded in a workspace, and where the list is. */
type Kept = { opened: ReadonlyMap<string, boolean>; place: ListPlace }
const kept = new Map<string, Kept>()

function keptOf(workspace: string): Kept {
  const state = kept.get(workspace) ?? { opened: new Map<string, boolean>(), place: { top: 0 } }
  kept.set(workspace, state)
  return state
}

function rowsOf(
  { documents, folders }: DocumentFolder,
  isOpen: (folder: DocumentFolder) => boolean,
  depth = 0
): Row[] {
  return [
    ...folders.flatMap((folder): Row[] => {
      const open = isOpen(folder)
      return [
        { kind: 'folder', folder, depth, isOpen: open },
        ...(open ? rowsOf(folder, isOpen, depth + 1) : [])
      ]
    }),
    ...documents.map((document): Row => ({ kind: 'document', document, depth }))
  ]
}

const keyOf = (row: Row): string =>
  row.kind === 'folder' ? `${row.folder.path}/` : row.document.relativePath

export function FilesPanel({
  workspaceName,
  openNotes,
  changed,
  onJump
}: {
  workspaceName: string
  /** Of each document, by its path in the workspace. */
  openNotes: ReadonlyMap<string, number>
  changed: ReadonlySet<string>
  /** Looks for a document by its name. */
  onJump: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const jumpKeys = useOptionalShortcutLabel('editor.markdownGoTo')
  const reader = useReaderDocument()
  const workspace = reader?.file.worktreeId ?? ''
  const [{ opened, place }, setKept] = useState(() => keptOf(workspace))
  const tree = reader?.group.tree
  const current = reader?.file.relativePath ?? ''
  const rows = useMemo(
    () =>
      tree
        ? rowsOf(
            tree,
            ({ path }) =>
              opened.get(path) ?? (tree.total <= SHOW_ALL || current.startsWith(`${path}/`))
          )
        : [],
    [tree, opened, current]
  )
  if (!reader) {
    return null
  }
  const { group, open } = reader
  const levels = group.folder === '' ? [] : group.folder.split('/')
  // One line has room for the folder above; the ones over that are behind the dots.
  const above = [
    ...(levels.length > 2
      ? [{ path: levels.slice(0, -2).join('/'), name: '…' }]
      : levels.length > 0
        ? [{ path: '', name: workspaceName }]
        : []),
    ...(levels.length > 1 ? [{ path: levels.slice(0, -1).join('/'), name: levels.at(-2)! }] : [])
  ].map((level) => ({ ...level, label: level.path || workspaceName }))
  const toggle = (path: string, isOpen: boolean): void => {
    const state = { opened: new Map(opened).set(path, isOpen), place }
    kept.set(workspace, state)
    setKept(state)
  }
  const openAs = (document: MarkdownDocument, how: OpenPlace): void => open(document, how)
  const hasFolders = group.tree.folders.length > 0
  const beforeRows = (
    <>
      <button type="button" className="markdown-reader-file-search" onClick={onJump}>
        <Search aria-hidden />
        <span>{t('markdownReader.page.jumpToFile', 'Go to a file…')}</span>
        {jumpKeys ? <kbd>{jumpKeys}</kbd> : null}
      </button>
      <nav
        className="markdown-reader-path"
        aria-label={t('markdownReader.files.location', 'Location')}
      >
        {above.map(({ path, name, label }) => (
          <Fragment key={path}>
            <button
              type="button"
              title={label}
              aria-label={label}
              onClick={() => group.choose(path)}
            >
              {name}
            </button>
            <ChevronRight className="size-3 shrink-0" aria-hidden />
          </Fragment>
        ))}
        <span aria-current="location" title={group.folder || workspaceName}>
          {levels.at(-1) ?? workspaceName}
        </span>
        {group.folder === group.ownFolder ? null : (
          <Button
            variant="ghost"
            size="icon-xs"
            className="ml-auto"
            aria-label={t('markdownReader.files.back', 'Back to the group of this document')}
            title={t('markdownReader.files.back', 'Back to the group of this document')}
            onClick={() => group.choose(group.ownFolder)}
          >
            <LocateFixed />
          </Button>
        )}
      </nav>
      {isFolderOnly(reader.documents) ? (
        <p className="markdown-reader-notice">
          {t(
            'markdownReader.files.folderOnly',
            'This workspace has too many documents to list, so only this folder is here.'
          )}
        </p>
      ) : null}
    </>
  )
  return (
    <PanelList
      label={t('markdownReader.files.title', 'Files')}
      rows={rows}
      rowHeight={ROW_HEIGHT}
      keyOf={keyOf}
      activeKey={current}
      place={place}
      above={beforeRows}
    >
      {(row) => {
        const style = { paddingLeft: 6 + row.depth * 16 }
        if (row.kind === 'folder') {
          const { path, name, total } = row.folder
          return (
            <button
              type="button"
              className="markdown-reader-row is-file"
              style={style}
              aria-expanded={row.isOpen}
              title={path}
              onClick={() => toggle(path, !row.isOpen)}
            >
              <ChevronRight className="is-fold" aria-hidden />
              <Folder aria-hidden />
              <span className="markdown-reader-row-name">{name}</span>
              <span className="markdown-reader-total">{total}</span>
            </button>
          )
        }
        const { document } = row
        const { relativePath, basename } = document
        const isCurrent = relativePath === current
        return (
          <ContextMenu>
            <ContextMenuTrigger asChild>
              <button
                type="button"
                className={cn('markdown-reader-row is-file', isCurrent && 'is-active')}
                style={style}
                aria-current={isCurrent ? 'page' : undefined}
                title={relativePath}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey) {
                    openAs(document, 'tab')
                  } else if (!isCurrent) {
                    openAs(document, 'here')
                  }
                }}
                onDoubleClick={() => openAs(document, 'tab')}
              >
                {hasFolders ? <span className="markdown-reader-row-indent" aria-hidden /> : null}
                <FileText aria-hidden />
                <span className="markdown-reader-row-name">{basename}</span>
                {!isCurrent && changed.has(relativePath) ? (
                  <span
                    className="markdown-reader-changed"
                    role="img"
                    aria-label={t('markdownReader.files.changed', 'Changed since you read it')}
                    title={t('markdownReader.files.changed', 'Changed since you read it')}
                  />
                ) : null}
                <OpenNoteCount count={openNotes.get(relativePath) ?? 0} />
              </button>
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem onSelect={() => openAs(document, 'tab')}>
                {t('markdownReader.files.openTab', 'Open in a new tab')}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => openAs(document, 'side')}>
                {t('markdownReader.files.openSide', 'Open on the right')}
              </ContextMenuItem>
              <ContextMenuItem
                onSelect={() => void window.api.ui.writeClipboardText(document.filePath)}
              >
                {t('markdownReader.files.copyPath', 'Copy path')}
              </ContextMenuItem>
              <ContextMenuItem
                onSelect={() => appStoreActions.revealInExplorer(workspace, document.filePath)}
              >
                {t('markdownReader.files.reveal', 'Show in the file tree')}
              </ContextMenuItem>
              {parentFolder(relativePath) === group.folder ? null : (
                <ContextMenuItem onSelect={() => group.choose(parentFolder(relativePath))}>
                  {t('markdownReader.files.onlyThisFolder', 'Show only this folder')}
                </ContextMenuItem>
              )}
            </ContextMenuContent>
          </ContextMenu>
        )
      }}
    </PanelList>
  )
}
