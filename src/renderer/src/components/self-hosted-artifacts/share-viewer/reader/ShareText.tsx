import type { ReactNode, RefObject } from 'react'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { MarkdownPreviewBody } from '@/components/editor/markdown-preview/render-tree/MarkdownPreviewBody'
import type { ComparedDocument } from '@/components/markdown-reader/changes/compare-documents'
import { ComparedText } from '@/components/markdown-reader/changes/ComparedText'
import { useTranslate } from '@/i18n/use-translate'
import { ShareCommentHighlights } from '../ShareCommentHighlights'
import { ShareAnchorContext, ShareTitleContext } from '../share-document-context'
import { useShareComments } from '../share-viewer-comments-state'
import { SHARE_MARKDOWN_COMPONENTS } from '../share-viewer-markdown-components'
import type { ShareDocument } from '../viewer-document'
import { ShareCommentBubbles } from './ShareCommentBubbles'
import { ShareDraftCard } from './ShareDraftCard'
import { ShareSelectionBar } from './ShareSelectionBar'
import { useShareThemeIsDark } from './share-theme'
import type { ShareCommentList } from './use-share-comment-list'

/** The document in its scroller, with the bar over it and what comments put into it. */
export function ShareText({
  shared,
  isReady,
  scroller,
  body,
  bar,
  titleLine,
  title,
  isTitleInBar,
  head,
  compared,
  end,
  isPhone,
  isCommentSheetOpen,
  areCommentsShown,
  list,
  onAnchor,
  onStartComment
}: {
  shared: ShareDocument
  isReady: boolean
  scroller: RefObject<HTMLDivElement | null>
  body: RefObject<HTMLDivElement | null>
  bar: ReactNode
  /** Null for a document that does not start with a title: the name of the file is it. */
  titleLine: number | null
  title: string
  isTitleInBar: boolean
  /** Below the title. */
  head: ReactNode
  compared: ComparedDocument | null
  /** After the text. */
  end: ReactNode
  isPhone: boolean
  isCommentSheetOpen: boolean
  areCommentsShown: boolean
  list: ShareCommentList
  onAnchor: (anchor: string) => void
  onStartComment: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const isDark = useShareThemeIsDark()
  const { comments } = useShareComments()
  const currentId = areCommentsShown ? list.current?.id : undefined
  return (
    <div
      ref={scroller}
      tabIndex={0}
      className={`markdown-preview share-scroller ${isDark ? 'markdown-dark' : 'markdown-light'}`}
      // What is at the end can still be read above the sheet.
      style={isCommentSheetOpen ? { paddingBottom: '60dvh' } : undefined}
    >
      {bar}
      {/* Why: OS page translation can replace react-owned text nodes and crash reconciliation. */}
      <div ref={body} className="markdown-body orca-share-body" translate="no">
        {titleLine === null ? (
          <>
            <div className={isTitleInBar ? 'share-title is-in-bar' : 'share-title'}>
              <h1>{title}</h1>
            </div>
            {head}
          </>
        ) : null}
        <ShareTitleContext
          value={
            titleLine === null ? null : { line: titleLine, isInBar: isTitleInBar, below: head }
          }
        >
          <ShareAnchorContext value={onAnchor}>
            {!isReady ? (
              <p role="status" className="share-preparing">
                <LoadingSpinner />
                {t('editor.markdownPreview.preparing', 'Preparing preview…')}
              </p>
            ) : compared ? (
              <ComparedText tree={compared.tree} components={SHARE_MARKDOWN_COMPONENTS} />
            ) : (
              <MarkdownPreviewBody
                content={shared.markdown}
                components={SHARE_MARKDOWN_COMPONENTS}
              />
            )}
          </ShareAnchorContext>
        </ShareTitleContext>
        {isReady ? (
          <>
            {end}
            <ShareCommentHighlights
              bodyRef={body}
              comments={comments}
              currentId={currentId}
              onChoose={list.show}
            />
            <ShareCommentBubbles
              bodyRef={body}
              comments={list.groups.open}
              currentId={list.tab === 'open' ? currentId : undefined}
              isPhone={isPhone}
              onOpen={(here) => {
                // Pressed again, the same bubble goes on to its next comment.
                const at = here.findIndex(({ id }) => id === currentId)
                list.show(here[(at + 1) % here.length]!)
              }}
            />
            <ShareSelectionBar bodyRef={body} onStart={onStartComment} />
            <ShareDraftCard bodyRef={body} relativePath={shared.relativePath} onSaved={list.show} />
          </>
        ) : null}
      </div>
    </div>
  )
}
