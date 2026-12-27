import { useEffect, useMemo, useRef, useState } from 'react'
import { List } from 'lucide-react'
import { buildMarkdownTableOfContents } from '@/components/editor/markdown/navigation/markdown-table-of-contents'
import { CompareBar } from '@/components/markdown-reader/changes/CompareBar'
import { SideToggle } from '@/components/markdown-reader/layout/SideToggle'
import { flatHeadings } from '@/components/markdown-reader/contents/flat-headings'
import { titleLine as findTitleLine } from '@/components/markdown-reader/document-info/title-line'
import { JumpDialog } from '@/components/markdown-reader/jump/JumpDialog'
import { characterSize } from '@/components/markdown-reader/layout/reading-layout'
import { useIsSettled } from '@/components/markdown-reader/layout/panel-slide'
import { useTranslate } from '@/i18n/use-translate'
import type { MarkdownDocument } from '../../../../../../shared/file-listing/file-document'
import { ShareCommentPlacementsProvider } from '../ShareCommentPlacements'
import { useShareComments } from '../share-viewer-comments-state'
import type { ArtifactShareRevision } from '../../../../../../shared/self-hosted-artifacts/artifact-share-documents-contract'
import type { ShareDocument } from '../viewer-document'
import { useUpdateNotice } from './use-update-notice'
import { CommentCount } from '@/components/markdown-reader/notes/CommentCount'
import { useCloseWithBack } from './share-history'
import { ShareCommentPanel } from './ShareCommentPanel'
import { ShareDocumentHead } from './ShareDocumentHead'
import { ShareFindBar } from './ShareFindBar'
import { ShareMoreMenu } from './ShareMoreMenu'
import { ShareNavPanel } from './ShareNavPanel'
import { SharePhoneBar } from './SharePhoneBar'
import { ShareReadingProgress } from './ShareReadingProgress'
import { ShareResume } from './ShareResume'
import { ShareSiblings } from './ShareSiblings'
import { ShareText } from './ShareText'
import { ShareTitleBar } from './ShareTitleBar'
import { shareBarLayout } from './share-reading-layout'
import { useReadyToDraw } from './use-ready-to-draw'
import { useHideOnScroll } from './use-hide-on-scroll'
import { printSharePage } from './share-print'
import { useShareChangeSteps } from './use-share-change-steps'
import { useShareChanges } from './use-share-changes'
import { useShareCommentList } from './use-share-comment-list'
import { useShareDocuments } from './use-share-documents'
import { useShareFind } from './use-share-find'
import { useShareKeys } from './use-share-keys'
import { useSharePanels } from './use-share-panels'
import { useSharePlace } from './use-share-place'
import { useTitleAway } from './use-title-away'
import { useIsPhone, usePresence, useWindowWidth } from './use-window-shape'

type ShareReaderProps = {
  document: ShareDocument
  /** When it and its comments last changed, as far as that is known. */
  revision: ArtifactShareRevision | null
  onOpen: (document: MarkdownDocument) => void
}

/** A shared document with its contents, its group and its comments around it. */
export function ShareReader(props: ShareReaderProps): React.JSX.Element {
  const body = useRef<HTMLDivElement>(null)
  const [drawn, setDrawn] = useState(0)
  return (
    <ShareCommentPlacementsProvider bodyRef={body} revision={drawn}>
      <Reader {...props} body={body} onDrawn={setDrawn} />
    </ShareCommentPlacementsProvider>
  )
}

function Reader({
  document: shared,
  revision,
  onOpen,
  body,
  onDrawn
}: ShareReaderProps & {
  body: React.RefObject<HTMLDivElement | null>
  /** The text is another one: with what changed in it, or without. */
  onDrawn: React.Dispatch<React.SetStateAction<number>>
}): React.JSX.Element {
  const t = useTranslate()
  const { markdown, relativePath } = shared
  const scroller = useRef(document.documentElement)
  const isPhone = useIsPhone()
  const viewport = useWindowWidth()
  const isReady = useReadyToDraw(markdown)
  const group = useShareDocuments(relativePath, revision)
  // The panels that the page opens with are there at once; from then on they slide.
  const isSettled = useIsSettled('page')
  const titleLine = useMemo(() => findTitleLine(markdown), [markdown])
  const allContents = useMemo(
    () => (isReady ? buildMarkdownTableOfContents(markdown) : []),
    [isReady, markdown]
  )
  const first = allContents[0]
  const hasTitle = titleLine !== null && first !== undefined
  const fileName = shared.title
  const title = hasTitle ? first.title : fileName.replace(/\.(?:md|mdx|markdown)$/i, '')
  useEffect(() => {
    document.title = title
  }, [title])
  // The title is above the text all the time, so it is not one of its sections.
  const contents = useMemo(
    () => (hasTitle ? [...first.children, ...allContents.slice(1)] : allContents),
    [hasTitle, first, allContents]
  )
  const headings = useMemo(() => flatHeadings(contents), [contents])
  const hasFiles = group !== null && group.inOrder.length > 1
  const hasNav = headings.length > 1 || hasFiles

  const panels = useSharePanels({ viewport, isPhone, hasNav, scroller, body })
  const { layout } = panels
  const changes = useShareChanges({ relativePath, markdown, isReady, group })
  const [isCompareAsked, setIsCompareAsked] = useState(false)
  const [arePropertiesOpen, setArePropertiesOpen] = useState(false)
  const isComparing = isCompareAsked && changes.compared !== null
  const place = useSharePlace({
    scroller,
    body,
    headings,
    relativePath,
    isReady,
    gap: (isPhone ? 64 : 72) + (isComparing ? 56 : 0)
  })
  const steps = useShareChangeSteps({
    body,
    scroller,
    compared: changes.compared,
    isComparing,
    goTo: place.goTo,
    onDrawn
  })
  useUpdateNotice({
    markdown,
    changes: changes.compared?.changes ?? 0,
    onShow: () => (isComparing ? steps.goToNearest() : setIsCompareAsked(true))
  })
  const { available, moving, cancelDraft, chooseAgain, draft } = useShareComments()
  const list = useShareCommentList({
    headings,
    scroller,
    body,
    isPhone,
    goTo: place.goTo,
    openPanel: panels.openComments
  })
  const find = useShareFind(body, scroller, place)
  const findInput = useRef<HTMLInputElement>(null)
  const openFind = (): void => {
    panels.closeOverlay()
    find.open()
    findInput.current?.focus()
  }
  const [isJumping, setIsJumping] = useState<'all' | 'files' | null>(null)
  const overlay = useRef<HTMLElement>(null)
  const print = (): void =>
    void printSharePage(t('markdownReader.page.preparingPrint', 'Preparing to print…'))
  useShareKeys({
    panels,
    find,
    findInput,
    openFind,
    onJump: () => setIsJumping('all'),
    onPrint: print,
    list,
    overlay,
    isPhone,
    onEscape: moving && !draft ? cancelDraft : undefined
  })
  // On a phone "back" closes what is open, the last one first, before it leaves the page.
  useCloseWithBack(find.isOpen, find.close)
  useCloseWithBack(moving !== null, cancelDraft)
  useCloseWithBack(draft !== null, moving ? chooseAgain : cancelDraft)
  useCloseWithBack(isJumping !== null, () => setIsJumping(null))
  const phoneBar = useRef<HTMLElement>(null)
  useHideOnScroll(
    phoneBar,
    scroller,
    !isPhone || find.isOpen || isComparing,
    panels.overlay !== null
  )
  const isTitleAway = useTitleAway(isPhone, `${isReady}:${isComparing}`)
  const isNavPresent = usePresence(panels.isNavShown)
  const isCommentsPresent = usePresence(panels.isCommentsShown)

  const current = group?.byPath.get(relativePath)
  const total = list.groups.open.length + list.groups.resolved.length + list.groups.outdated.length
  const compareBar =
    isComparing && changes.compared ? (
      <CompareBar
        at={steps.at}
        changes={changes.compared.changes}
        added={changes.compared.added}
        removed={changes.compared.removed}
        isTooLong={changes.compared.isTooLong}
        onStep={steps.goTo}
        onMarkRead={() => {
          setIsCompareAsked(false)
          changes.markRead()
        }}
        onClose={() => setIsCompareAsked(false)}
      />
    ) : null
  const head = (
    <ShareDocumentHead
      fileName={hasTitle ? fileName : ''}
      markdown={markdown}
      modifiedAt={current?.modifiedAt ?? null}
      comments={total}
      changes={changes.compared?.changes ?? 0}
      isComparing={isComparing}
      compareBar={compareBar}
      arePropertiesOpen={arePropertiesOpen}
      onPropertiesToggle={setArePropertiesOpen}
      onComments={panels.openComments}
      onCompare={() => setIsCompareAsked(!isComparing)}
    />
  )
  const barLayout = shareBarLayout(layout, { viewport, title, isFinding: find.isOpen })
  const arePanelsShown = panels.isNavShown || panels.isCommentsShown
  const onWidth = layout.isAdjustable ? panels.setWidth : undefined
  const findBar = find.isOpen ? <ShareFindBar find={find} inputRef={findInput} /> : null
  const menu = (
    <ShareMoreMenu
      title={title}
      fileName={fileName}
      markdown={markdown}
      isPhone={isPhone}
      folded={
        !isPhone && barLayout.areToolsFolded
          ? { arePanelsShown, onTogglePanels: panels.toggleBoth, width: panels.width, onWidth }
          : undefined
      }
      textSize={panels.textSize}
      onTextSize={panels.setTextSize}
      onJump={hasNav ? () => setIsJumping('all') : undefined}
      onPrint={print}
    />
  )
  const nav = (
    <ShareNavPanel
      contents={contents}
      headings={headings}
      activeId={place.activeId}
      counts={list.counts}
      group={group}
      current={relativePath}
      openComments={(path) =>
        path === relativePath && available
          ? list.groups.open.length + list.groups.outdated.length
          : (group?.byPath.get(path)?.openComments ?? 0)
      }
      changed={changes.changedDocuments}
      onNavigate={(id) => {
        panels.closeOverlay()
        place.navigate(id)
      }}
      onOpen={(document) => {
        panels.closeOverlay()
        onOpen(document)
      }}
      onJump={() => {
        panels.closeOverlay()
        setIsJumping('files')
      }}
    />
  )
  const comments = (
    <ShareCommentPanel
      title={title}
      file={relativePath}
      markdown={markdown}
      list={list}
      isPhone={isPhone}
      onMove={(comment) => {
        panels.closeOverlay()
        list.move(comment)
      }}
      onClose={panels.closeOverlay}
    />
  )
  const style: React.CSSProperties & Record<`--${string}`, string> = {
    '--share-left': `${isPhone ? 0 : layout.left}px`,
    '--share-size': isPhone ? 'auto' : `${layout.size}px`,
    '--share-window': `${viewport}px`,
    ...barLayout.style,
    '--share-text': `${characterSize(panels.textSize) + (isPhone ? 1 : 0)}px`
  }
  const activeAt = headings.findIndex(({ id }) => id === place.activeId)
  const panelClass = (side: string, isDocked: boolean): string =>
    `share-panel is-${side}${isDocked ? '' : ' is-over'}`
  return (
    <div
      data-settled={isSettled || undefined}
      data-title-yields={barLayout.isTitleYielding || undefined}
      className={isPhone ? 'share-reader is-phone' : 'share-reader'}
      style={style}
    >
      <ShareText
        shared={shared}
        isReady={isReady}
        body={body}
        titleLine={hasTitle ? titleLine : null}
        title={title}
        titleTip={!isPhone && barLayout.isTitleCut ? title : undefined}
        head={head}
        tree={isComparing ? changes.compared?.tree : changes.compared?.marked}
        isPhone={isPhone}
        isCommentSheetOpen={isPhone && panels.overlay === 'comments'}
        areCommentsShown={panels.isCommentsShown}
        list={list}
        onAnchor={place.navigate}
        onStartComment={panels.closeOverlay}
        bar={
          isPhone ? (
            <SharePhoneBar
              barRef={phoneBar}
              section={headings[Math.max(0, activeAt)]?.title}
              position={activeAt + 1}
              count={headings.length}
              hasNav={hasNav}
              isNavOpen={panels.overlay === 'nav'}
              areCommentsOpen={panels.overlay === 'comments'}
              openComments={list.groups.open.length}
              menu={menu}
              findBar={findBar}
              onNav={panels.toggleNav}
              onFind={openFind}
              onComments={panels.toggleComments}
            />
          ) : (
            <ShareTitleBar
              title={title}
              isTitleAway={isTitleAway}
              place={group?.name ?? ''}
              computer={barLayout.hasOrigin ? shared.computer : undefined}
              isFolded={barLayout.areToolsFolded}
              arePanelsShown={arePanelsShown}
              width={panels.width}
              menu={menu}
              findBar={findBar}
              onFind={openFind}
              onTogglePanels={panels.toggleBoth}
              onWidth={onWidth}
            />
          )
        }
        end={<ShareSiblings group={group} current={relativePath} onOpen={onOpen} />}
      />
      {isReady ? <ShareReadingProgress scroller={scroller} body={body} /> : null}

      {isPhone && isNavPresent ? (
        <div
          className="share-scrim"
          inert={panels.overlay !== 'nav'}
          onClick={panels.closeOverlay}
        />
      ) : null}
      {isNavPresent ? (
        <nav
          ref={panels.overlay === 'nav' ? overlay : undefined}
          className={isPhone ? 'share-drop' : panelClass('left', panels.isNavDocked)}
          aria-label={t('markdownReader.nav', 'Contents and files')}
          inert={!panels.isNavShown}
        >
          {nav}
        </nav>
      ) : null}
      {hasNav && !isPhone ? (
        <SideToggle
          side="left"
          label={
            headings.length > 1
              ? t('markdownReader.contents.title', 'Contents')
              : t('markdownReader.files.title', 'Files')
          }
          isOpen={panels.isNavShown}
          onToggle={panels.toggleNav}
        >
          <List aria-hidden />
        </SideToggle>
      ) : null}
      {isCommentsPresent ? (
        <section
          ref={panels.overlay === 'comments' ? overlay : undefined}
          className={isPhone ? 'share-sheet' : panelClass('right', panels.isCommentsDocked)}
          aria-label={t('markdownReader.notes.title', 'Comments')}
          inert={!panels.isCommentsShown}
        >
          {comments}
        </section>
      ) : null}
      {isPhone ? null : (
        <SideToggle
          side="right"
          label={t('markdownReader.notes.title', 'Comments')}
          detail={t('markdownReader.openNotes', '{{count}} open comments', {
            count: list.groups.open.length,
            defaultValue_one: '{{count}} open comment'
          })}
          isOpen={panels.isCommentsShown}
          onToggle={panels.toggleComments}
        >
          <CommentCount count={list.groups.open.length} />
        </SideToggle>
      )}
      {place.lastRead && !isComparing && !moving ? <ShareResume lastRead={place.lastRead} /> : null}
      {isJumping ? (
        <JumpDialog
          headings={isJumping === 'files' ? [] : headings}
          activeId={isJumping === 'files' ? undefined : place.activeId}
          titleOf={({ relativePath: path }) => group?.byPath.get(path)?.title}
          group={group?.inOrder ?? []}
          all={[]}
          current={relativePath}
          onHeading={place.navigate}
          onDocument={onOpen}
          onClose={() => setIsJumping(null)}
        />
      ) : null}
    </div>
  )
}
