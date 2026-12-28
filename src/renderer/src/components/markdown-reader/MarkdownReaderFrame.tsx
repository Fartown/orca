import {
  useCallback,
  useEffectEvent,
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
import { listedContents } from './contents/listed-contents'
import { useActiveHeading } from './contents/use-active-heading'
import { Comparison } from './changes/Comparison'
import { useChangedDocuments } from './changes/use-changed-documents'
import { TitleInHeader } from './document-info/TitleInHeader'
import { openReaderDocument } from './documents/open-reader-document'
import { useDocumentGroup } from './documents/use-document-group'
import { JumpDialog } from './jump/JumpDialog'
import { CarryPlace, useCarriedPlace } from './layout/carry-place'
import { holdReadingPlace } from './layout/hold-reading-place'
import { NavPanel } from './layout/NavPanel'
import { slideText, useIsSettled, usePresence } from './layout/panel-slide'
import { ReadingProgress } from './layout/ReadingProgress'
import { ReaderSideToggle } from './layout/ReaderSideToggle'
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
import { ReaderDocumentContext, type ReaderDocument } from './reader-document'
import {
  READER_FIND_EVENT,
  READER_JUMP_EVENT,
  READER_SIDES_EVENT,
  ReaderSession,
  ReaderSessionContext,
  type ReaderView
} from './reader-session'
import './reader-frame.css'

type Side = 'nav' | 'notes'

const NO_DOCUMENTS: readonly MarkdownDocument[] = []
const EDITABLE = 'input,textarea,select,[contenteditable="true"]'
const BUBBLE = '.markdown-reader-bubble'

type FrameBox = {
  pane: number
  top: number
  /** Takes the buttons that open the panels when there is no room for them beside the text. */
  header: Element | null
}

function useFrameBox(
  frame: React.RefObject<HTMLDivElement | null>,
  view: ReaderView | null
): FrameBox {
  const [box, setBox] = useState<FrameBox>({ pane: 0, top: 0, header: null })
  const scroller = view?.scroller
  useLayoutEffect(() => {
    const element = frame.current
    if (!element) {
      return
    }
    const measure = (): void => {
      const pane = scroller?.clientWidth ?? element.clientWidth
      const top = scroller
        ? Math.round(scroller.getBoundingClientRect().top - element.getBoundingClientRect().top)
        : 0
      const header =
        element.parentElement
          ?.closest(':has(> .editor-header)')
          ?.querySelector(':scope > .editor-header .markdown-reader-side-slot') ?? null
      // A hidden tab has no size, and keeps the one it had.
      if (pane > 0) {
        setBox((prior) =>
          prior.pane === pane && prior.top === top && prior.header === header
            ? prior
            : { pane, top, header }
        )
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
  const { view, needsContents, shownChange } = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot
  )
  useCarriedPlace(view)
  const { pane, top, header } = useFrameBox(frame, view)
  const preferences = useReaderPreferences()
  const zoomLevel = useAppStoreKey('editorFontZoomLevel')
  const keybindings = useAppStoreKey('keybindings')
  const navWidth = clampMarkdownTocPanelWidth(
    useAppStoreKey('markdownTocPanelWidth'),
    pane || undefined
  )
  const [over, setOver] = useState<Side | null>(null)
  /** To a heading or a document, or only to a document. */
  const [jump, setJump] = useState<'all' | 'documents' | null>(null)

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
  const contents = useMemo(
    () => (view && needsContents ? listedContents(view, content) : null),
    [view, needsContents, content]
  )
  const headings = useMemo(() => flatHeadings(contents ?? []), [contents])
  const { activeId, hold } = useActiveHeading(view)
  const reading = headings.some(({ id }) => id === activeId) ? activeId : headings[0]?.id
  const hasFiles = group.inOrder.length > 1 || group.folder !== group.ownFolder
  const hasContents = contents === null || headings.length > 1
  const fontSize = readerFontSize(preferences.textSize, zoomLevel)
  const room = {
    pane,
    width: preferences.width,
    fontSize,
    navWidth,
    hasNav: hasFiles || hasContents,
    hasNotes: notes !== null,
    hasOpenNotes: waiting > 0,
    hasHeader: header !== null
  }
  const chosen = readingLayout({ ...room, nav: preferences.nav, notes: preferences.notes })
  const layout = preferences.isFocused
    ? readingLayout({ ...room, nav: 'closed', notes: 'closed' })
    : chosen
  const { navDocked, notesDocked, navFits, notesFit, bothFit, isSlim } = layout
  const toggleSlot = isSlim ? header : null
  const isNavShown = navDocked || (over === 'nav' && (hasFiles || hasContents))
  const areNotesShown = notes !== null && (notesDocked || over === 'notes')
  const documentKey = JSON.stringify([file.worktreeId, file.filePath])
  const isSliding = useIsSettled(view && contents ? documentKey : null)
  // The next document has a place of its own to go on from.
  useLayoutEffect(() => session.update({ isUnderWay: false }), [session, documentKey])
  const isNavPresent = usePresence(isNavShown)
  const areNotesPresent = usePresence(areNotesShown)
  const { left, size } = layout

  const heldView = useRef(view)
  useLayoutEffect(() => {
    heldView.current = view
  }, [view])
  const { width } = preferences
  const drawn = useRef({ pane: 0, left: 0, width, isSliding: false })
  useLayoutEffect(() => {
    const style = frame.current?.style
    if (!style || pane === 0) {
      return
    }
    holdReadingPlace(heldView.current, () => {
      style.setProperty('--reader-left', `${left}px`)
      style.setProperty('--reader-size', `${size}px`)
      style.setProperty('--reader-font-size', `${fontSize}px`)
    })
    const before = drawn.current
    drawn.current = { pane, left, width, isSliding }
    // With the pane itself, and with the slider, the text has to keep up at once.
    const isDragged = before.pane !== pane || (before.width !== width && typeof width === 'number')
    if (heldView.current && before.isSliding && isSliding && !isDragged) {
      slideText(heldView.current, before.left - left)
    }
  }, [pane, left, size, fontSize, width, isSliding])

  // The text comes first: its headings take a pass over all of it.
  const hasView = view !== null
  useLayoutEffect(() => session.update({ needsContents: hasView }), [session, hasView])

  const show = (side: Side): void => {
    const isNav = side === 'nav'
    if (!(isNav ? navFits : notesFit)) {
      setOver(side)
      return
    }
    setOver(null)
    const other: Side = isNav ? 'notes' : 'nav'
    updateReaderPreferences({
      [side]: 'open',
      // The other one goes when both together leave too little for the text.
      ...((isNav ? notesDocked : navDocked) ? { [other]: bothFit ? 'open' : 'auto' } : {}),
      // What was put away with this one stays away.
      ...(getReaderPreferences().isFocused ? { isFocused: false, [other]: 'closed' } : {})
    })
  }
  const hide = (side: Side): void => {
    if (over === side) {
      setOver(null)
    } else {
      updateReaderPreferences({ [side]: 'closed' })
    }
  }
  /** Whatever the room, one press puts away what is there, and the next brings something back. */
  const toggleSides = useEffectEvent((): void => {
    if (isNavShown || areNotesShown) {
      setOver(null)
      if (navDocked || notesDocked) {
        updateReaderPreferences({ isFocused: true })
      }
    } else if (preferences.isFocused && (chosen.navDocked || chosen.notesDocked)) {
      updateReaderPreferences({ isFocused: false })
    } else {
      show(room.hasNav ? 'nav' : 'notes')
    }
  })
  const areKeysForThis = useKeysAreFor(frame)
  const onShowNote = useEffectEvent(() => (notesDocked ? undefined : show('notes')))
  useEffect(() => session.onShowNote(() => onShowNote()), [session])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const { target } = event
      if (
        event.defaultPrevented ||
        !(target instanceof Element) ||
        !(areKeysForThis(target) || toggleSlot?.contains(target))
      ) {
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
        run(() => setJump('all'))
      } else if (isFor('editor.markdownSidePanels')) {
        run(toggleSides)
      } else if (event.key === 'Escape' && over && !target.closest(EDITABLE)) {
        run(() => setOver(null))
      }
    }
    addAppKeyListener('keydown', onKeyDown)
    return () => removeAppKeyListener('keydown', onKeyDown)
  }, [keybindings, over, areKeysForThis, toggleSlot])

  useEffect(() => {
    const element = frame.current
    const find = (): void => session.getSnapshot().view?.openFind()
    const openJump = (): void => setJump('all')
    element?.addEventListener(READER_FIND_EVENT, find)
    const toggle = (): void => toggleSides()
    element?.addEventListener(READER_JUMP_EVENT, openJump)
    element?.addEventListener(READER_SIDES_EVENT, toggle)
    return () => {
      element?.removeEventListener(READER_FIND_EVENT, find)
      element?.removeEventListener(READER_JUMP_EVENT, openJump)
      element?.removeEventListener(READER_SIDES_EVENT, toggle)
    }
  }, [session])

  const goToHeading = (id: string): void => {
    if (over === 'nav') {
      setOver(null)
    }
    session.update({ isUnderWay: true })
    hold(id)
    view?.goToHeading(id)
  }
  const closeOver = ({ target, clientX, clientY }: React.PointerEvent): void => {
    // Another note is picked: the list stays, and goes to it.
    const isOnNote =
      over === 'notes' &&
      target instanceof Element &&
      (target.closest(BUBBLE) !== null || notes?.noteAt?.(clientX, clientY) !== undefined)
    if (!isOnNote) {
      setOver(null)
    }
  }
  return (
    <ReaderSessionContext value={session}>
      <ReaderDocumentContext value={reader}>
        <div
          ref={frame}
          className="markdown-reader"
          data-kind={kind}
          data-slim={isSlim || undefined}
        >
          <div className="markdown-reader-text" onPointerDownCapture={over ? closeOver : undefined}>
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
            {view && contents ? (
              <ResumeReading
                key={documentKey}
                view={view}
                headings={headings}
                file={file}
                isHidden={shownChange !== null || notes?.isMoving === true}
              />
            ) : null}
            {isNavPresent ? (
              <NavPanel
                view={view}
                contents={contents}
                reading={reading}
                hasFiles={hasFiles}
                documentKey={documentKey}
                workspaceName={workspacePath?.split(/[\\/]/).findLast(Boolean) ?? ''}
                openNotes={openNotes}
                changed={changed}
                width={navWidth}
                pane={pane}
                isOver={!navDocked && !navFits}
                isLeaving={!isNavShown}
                isSliding={isSliding}
                onHeading={goToHeading}
                onJumpToFile={() => setJump('documents')}
              />
            ) : null}
            {hasFiles || hasContents ? (
              <ReaderSideToggle
                side="left"
                label={
                  hasContents
                    ? t('markdownReader.contents.title', 'Contents')
                    : t('markdownReader.files.title', 'Files')
                }
                isOpen={isNavShown}
                header={toggleSlot}
                onToggle={() => (isNavShown ? hide('nav') : show('nav'))}
              >
                <List aria-hidden />
              </ReaderSideToggle>
            ) : null}
            {notes && areNotesPresent ? (
              <NotesPanel
                key={documentKey}
                notes={notes}
                isOver={!notesDocked && !notesFit}
                isLeaving={!areNotesShown}
                isSliding={isSliding}
                areKeysForThis={areKeysForThis}
              />
            ) : null}
            {notes ? (
              <ReaderSideToggle
                side="right"
                label={t('markdownReader.notes.title', 'Comments')}
                detail={t('markdownReader.openNotes', '{{count}} open comments', {
                  count: waiting,
                  defaultValue_one: '{{count}} open comment'
                })}
                isOpen={areNotesShown}
                header={toggleSlot}
                onToggle={() => (areNotesShown ? hide('notes') : show('notes'))}
              >
                <CommentCount count={waiting} />
              </ReaderSideToggle>
            ) : null}
          </div>
          {jump ? (
            <JumpDialog
              headings={jump === 'all' ? headings : []}
              activeId={jump === 'all' ? reading : undefined}
              group={group.inOrder}
              all={listed}
              current={file.relativePath}
              onHeading={goToHeading}
              onDocument={(document) => open(document, 'here')}
              onClose={() => setJump(null)}
            />
          ) : null}
        </div>
      </ReaderDocumentContext>
    </ReaderSessionContext>
  )
}
