import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react'
import { List } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'
import { getShortcutPlatform } from '@/lib/keyboard/shortcut-platform'
import { isMarkdownComment } from '@/lib/source-control/review/comments/diff-comment-compat'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { keybindingMatchesAction } from '../../../../shared/keybindings/matching'
import type { MarkdownDocument } from '../../../../shared/file-listing/file-document'
import { clampMarkdownTocPanelWidth } from '../../../../shared/editor/markdown/markdown-toc-panel-width'
import { isOpenNote } from '../../../../shared/markdown-reader/note-thread'
import { useDiffCommentView } from '../diff-comments/use-diff-comment-owner'
import { selectMarkdownDocumentWorktreePath } from '../editor/markdown/documents/markdown-document-worktree-path-selector'
import { flatHeadings } from './contents/flat-headings'
import { Comparison } from './changes/Comparison'
import { useChangedDocuments } from './changes/use-changed-documents'
import { TitleInHeader } from './document-info/TitleInHeader'
import { openReaderDocument } from './documents/open-reader-document'
import { useDocumentGroup } from './documents/use-document-group'
import { JumpDialog } from './jump/JumpDialog'
import { CarryPlace, useCarriedPlace } from './layout/carry-place'
import { holdReadingPlace } from './layout/hold-reading-place'
import { NavPanel } from './layout/NavPanel'
import { ReadingProgress } from './layout/ReadingProgress'
import { SideToggle } from './layout/SideToggle'
import { readerFontSize, readingLayout } from './layout/reading-layout'
import { useKeysAreFor } from './layout/use-keys-are-for'
import {
  getReaderPreferences,
  updateReaderPreferences,
  useReaderPreferences
} from './layout/reader-preferences'
import { CommentCount } from './notes/CommentCount'
import { NotesPanel } from './notes/NotesPanel'
import { ResumeReading } from './resume/ResumeReading'
import { stepNote } from './notes/notes-in-order'
import { ReaderDocumentContext, type ReaderDocument } from './reader-document'
import {
  READER_FIND_EVENT,
  READER_JUMP_EVENT,
  ReaderSession,
  ReaderSessionContext,
  type ReaderView
} from './reader-session'
import './reader-frame.css'

type Side = 'nav' | 'notes'

const NO_DOCUMENTS: readonly MarkdownDocument[] = []
const EDITABLE = 'input,textarea,select,[contenteditable="true"]'

function useFrameBox(
  frame: React.RefObject<HTMLDivElement | null>,
  view: ReaderView | null
): { pane: number; top: number } {
  const [box, setBox] = useState({ pane: 0, top: 0 })
  const scroller = view?.scroller
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) {
      return
    }
    const measure = (): void => {
      const pane = scroller?.clientWidth ?? element.clientWidth
      const top = scroller
        ? Math.round(
            scroller.getBoundingClientRect().top -
              element.getBoundingClientRect().top -
              // What the comparison takes above the text is not above the panels.
              Number.parseFloat(getComputedStyle(element.firstElementChild ?? element).paddingTop)
          )
        : 0
      // A hidden tab has no size, and keeps the one it had.
      if (pane > 0) {
        setBox((prior) => (prior.pane === pane && prior.top === top ? prior : { pane, top }))
      }
    }
    measure()
    const sizes = new ResizeObserver(measure)
    sizes.observe(element)
    if (scroller) {
      sizes.observe(scroller)
    }
    return () => sizes.disconnect()
  }, [frame, scroller])
  return box
}

/** What is around a Markdown document while it is read or edited: its headings, the documents it is read with, and its notes. */
export function MarkdownReaderFrame({
  file,
  content,
  kind,
  documents,
  viewKey,
  children
}: {
  file: OpenFile
  content: string
  kind: 'preview' | 'rich'
  documents: readonly MarkdownDocument[]
  /** What the scroll places of both views are kept under, where the reader has both. */
  viewKey?: string
  children: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const frame = useRef<HTMLDivElement>(null)
  const [session] = useState(() => new ReaderSession())
  const { view } = useSyncExternalStore(session.subscribe, session.getSnapshot)
  useCarriedPlace(view)
  const { pane, top } = useFrameBox(frame, view)
  const preferences = useReaderPreferences()
  const zoomLevel = useAppStoreKey('editorFontZoomLevel')
  const keybindings = useAppStoreKey('keybindings')
  const navWidth = clampMarkdownTocPanelWidth(
    useAppStoreKey('markdownTocPanelWidth'),
    pane || undefined
  )
  const [over, setOver] = useState<Side | null>(null)
  const [isJumping, setIsJumping] = useState(false)

  // A file from outside of the workspace has nothing around it that Orca may read.
  const isInWorkspace = documents.some(({ relativePath }) => relativePath === file.relativePath)
  const listed = isInWorkspace ? documents : NO_DOCUMENTS
  const group = useDocumentGroup(file.worktreeId, listed, file.relativePath)
  const open = useCallback<ReaderDocument['open']>(
    (document, place, anchor) => void openReaderDocument(file, document, kind, place, anchor),
    [file, kind]
  )
  const reader = useMemo<ReaderDocument>(
    () => ({ file, content, kind, documents: listed, group, open }),
    [file, content, kind, listed, group, open]
  )

  const workspacePath = useAppStoreFields(['worktreesByRepo', 'folderWorkspaces'], (state) =>
    selectMarkdownDocumentWorktreePath(state, file.worktreeId)
  )
  const { comments } = useDiffCommentView(file.worktreeId, file)
  const openNotes = useMemo(() => {
    const counts = new Map<string, number>()
    for (const note of comments ?? []) {
      if (isMarkdownComment(note) && isOpenNote(note)) {
        counts.set(note.filePath, (counts.get(note.filePath) ?? 0) + 1)
      }
    }
    return counts
  }, [comments])
  const changed = useChangedDocuments(reader)

  const notes = view?.notes ?? null
  const waiting = notes?.notes.filter(isOpenNote).length ?? 0
  const hasNothingToList = view?.contents.length === 0 && group.inOrder.length <= 1
  const chosen = {
    nav: preferences.isFocused ? 'closed' : preferences.nav,
    notes: preferences.isFocused ? 'closed' : preferences.notes
  } as const
  const fontSize = readerFontSize(preferences.textSize, zoomLevel)
  const layout = readingLayout({
    pane,
    width: preferences.width,
    fontSize,
    navWidth,
    hasNav: true,
    hasNotes: notes !== null,
    hasOpenNotes: waiting > 0,
    nav: chosen.nav === 'auto' && hasNothingToList ? 'closed' : chosen.nav,
    notes: chosen.notes
  })
  const isNavShown = layout.navDocked || over === 'nav'
  const areNotesShown = notes !== null && (layout.notesDocked || over === 'notes')
  const { left, size } = layout

  const heldView = useRef(view)
  useLayoutEffect(() => {
    heldView.current = view
  }, [view])
  useLayoutEffect(() => {
    const style = frame.current?.style
    if (style && pane > 0) {
      holdReadingPlace(heldView.current, () => {
        style.setProperty('--reader-left', `${left}px`)
        style.setProperty('--reader-size', `${size}px`)
        style.setProperty('--reader-font-size', `${fontSize}px`)
      })
    }
  }, [pane, left, size, fontSize])

  const needsContents = isNavShown || isJumping || (layout.navFits && chosen.nav === 'auto')
  useLayoutEffect(() => session.update({ needsContents }), [session, needsContents])

  const show = useCallback(
    (side: Side, fits: boolean) => {
      if (!fits) {
        setOver(side)
        return
      }
      setOver(null)
      const other: Side = side === 'nav' ? 'notes' : 'nav'
      updateReaderPreferences({
        [side]: 'open',
        // What was put away with this one stays away.
        ...(getReaderPreferences().isFocused ? { isFocused: false, [other]: 'closed' } : {})
      })
    },
    [setOver]
  )
  const hide = (side: Side): void => {
    if (over === side) {
      setOver(null)
    } else {
      updateReaderPreferences({ [side]: 'closed' })
    }
  }
  const { notesFit, notesDocked } = layout
  const areKeysForThis = useKeysAreFor(frame)
  useEffect(
    () => session.onShowNote(() => (notesDocked ? undefined : show('notes', notesFit))),
    [session, notesDocked, notesFit, show]
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const { target } = event
      if (event.defaultPrevented || !areKeysForThis(target)) {
        return
      }
      const isFor = (action: 'editor.markdownGoTo' | 'editor.markdownSidePanels'): boolean =>
        keybindingMatchesAction(action, event, getShortcutPlatform(), keybindings)
      const run = (act: () => void): void => {
        event.preventDefault()
        event.stopPropagation()
        act()
      }
      if (isFor('editor.markdownGoTo')) {
        run(() => setIsJumping(true))
      } else if (isFor('editor.markdownSidePanels')) {
        run(() => {
          setOver(null)
          updateReaderPreferences({ isFocused: !getReaderPreferences().isFocused })
        })
      } else if (event.key === 'Escape' && over && !target.closest(EDITABLE)) {
        run(() => setOver(null))
      } else if (
        (event.key === 'j' || event.key === 'k') &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.isComposing &&
        !target.closest(EDITABLE)
      ) {
        run(() => stepNote(session, event.key === 'j' ? 1 : -1))
      }
    }
    addAppKeyListener('keydown', onKeyDown)
    return () => removeAppKeyListener('keydown', onKeyDown)
  }, [session, keybindings, over, areKeysForThis])

  useEffect(() => {
    const element = frame.current
    const find = (): void => session.getSnapshot().view?.openFind()
    const jump = (): void => setIsJumping(true)
    element?.addEventListener(READER_FIND_EVENT, find)
    element?.addEventListener(READER_JUMP_EVENT, jump)
    return () => {
      element?.removeEventListener(READER_FIND_EVENT, find)
      element?.removeEventListener(READER_JUMP_EVENT, jump)
    }
  }, [session])

  const goToHeading = (id: string): void => {
    if (over === 'nav') {
      setOver(null)
    }
    view?.goToHeading(id)
  }
  const documentKey = JSON.stringify([file.worktreeId, file.filePath])
  const headings = useMemo(() => flatHeadings(view?.contents ?? []), [view])
  return (
    <ReaderSessionContext value={session}>
      <ReaderDocumentContext value={reader}>
        <div ref={frame} className="markdown-reader" data-kind={kind}>
          <div
            className="markdown-reader-text"
            onPointerDownCapture={over ? () => setOver(null) : undefined}
          >
            {viewKey ? <CarryPlace viewKey={viewKey} kind={kind} /> : null}
            {children}
          </div>
          <div className="markdown-reader-sides" style={{ top }} data-orca-export-hide="true">
            {view ? <ReadingProgress view={view} /> : null}
            {view && kind === 'preview' ? (
              <Comparison
                key={`compare:${documentKey}`}
                session={session}
                view={view}
                document={reader}
              />
            ) : null}
            {view ? <TitleInHeader key={`title:${documentKey}`} view={view} /> : null}
            {view ? <ResumeReading key={documentKey} view={view} file={file} /> : null}
            {isNavShown ? (
              <NavPanel
                view={view}
                documentKey={documentKey}
                workspaceName={workspacePath?.split(/[\\/]/).findLast(Boolean) ?? ''}
                openNotes={openNotes}
                changed={changed}
                width={navWidth}
                pane={pane}
                isOver={!layout.navDocked}
                onHeading={goToHeading}
              />
            ) : null}
            <SideToggle
              side="left"
              label={t('markdownReader.contents.title', 'Contents')}
              isOpen={isNavShown}
              onToggle={() => (isNavShown ? hide('nav') : show('nav', layout.navFits))}
            >
              <List aria-hidden />
            </SideToggle>
            {areNotesShown ? (
              <NotesPanel key={documentKey} notes={notes} isOver={!notesDocked} />
            ) : null}
            {notes ? (
              <SideToggle
                side="right"
                label={t('markdownReader.notes.title', 'Comments')}
                isOpen={areNotesShown}
                onToggle={() => (areNotesShown ? hide('notes') : show('notes', notesFit))}
              >
                <CommentCount count={waiting} />
              </SideToggle>
            ) : null}
          </div>
          {isJumping ? (
            <JumpDialog
              headings={headings}
              group={group.inOrder}
              all={listed}
              current={file.relativePath}
              onHeading={goToHeading}
              onDocument={(document) => open(document, 'here')}
              onClose={() => setIsJumping(false)}
            />
          ) : null}
        </div>
      </ReaderDocumentContext>
    </ReaderSessionContext>
  )
}
