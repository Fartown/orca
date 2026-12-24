import React, { useContext, useState } from 'react'
import { revealMarkdownNavigationDetails } from '@/components/editor/markdown/navigation/markdown-navigation-details'
import { getMarkdownReviewAnchorLabel } from '@/components/markdown-review-anchor-recovery/review-anchor-position'
import { Plus } from 'lucide-react'
import { DiffCommentCard } from '@/components/diff-comments/DiffCommentCard'
import { formatMarkdownReviewCardQuote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { getIntlLocale, translate } from '@/i18n/i18n'
import {
  getMarkdownPreviewBlockRange,
  hasMarkdownPreviewNestedBlock
} from '@/components/editor/markdown-preview/review/markdown-preview-block-model'
import type { MarkdownPreviewPositionNode } from '@/components/editor/markdown-preview/render-tree/markdown-preview-types'
import type { ArtifactShareComment } from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { ReviewCommentComposer } from './ReviewCommentComposer'
import { captureShareCommentBlock, type ShareCommentPlacement } from './share-comment-anchors'
import {
  SHARE_COMMENT_BLOCK_ATTRIBUTE,
  SHARE_COMMENT_CHROME_ATTRIBUTE,
  SHARE_COMMENT_ID_ATTRIBUTE
} from './share-comment-blocks'
import {
  SHARE_DRAFT_PLACEMENT_ID,
  shareCommentPlacementElement,
  useShareCommentPlacements
} from './ShareCommentPlacements'
import { useShareComments, type ShareCommentRange } from './share-viewer-comments-state'

/** True when the page is too narrow for a side rail; cards then sit under their block. */
export const ShareCommentInlineContext = React.createContext(false)

export function formatCommentTime(createdAt: string): string {
  return new Intl.DateTimeFormat(getIntlLocale(), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(createdAt))
}

/** The app's review-note card; a link carries no identity, so any reader may edit or delete. */
export function ShareCommentCard({
  comment,
  onContentResize
}: {
  comment: ArtifactShareComment
  onContentResize?: () => void
}): React.JSX.Element {
  const { editComment, deleteComment } = useShareComments()
  const placements = useShareCommentPlacements()
  return (
    <DiffCommentCard
      lineNumber={comment.endLine}
      startLine={comment.startLine === comment.endLine ? undefined : comment.startLine}
      // Same as the app's notes: a note whose text is gone says so.
      label={getMarkdownReviewAnchorLabel(placements.get(comment.id)?.kind === 'unresolved')}
      // Why the time in the author slot: the card's header shows no name, and no "Note" fallback.
      author={formatCommentTime(comment.updatedAt ?? comment.createdAt)}
      quote={formatMarkdownReviewCardQuote(comment.quote)}
      body={comment.body}
      onDelete={() => void deleteComment(comment.id)}
      onSubmitEdit={(body) => editComment(comment.id, body)}
      onContentResize={onContentResize}
      observeRenderedSize={onContentResize !== undefined}
    />
  )
}

function isCardControl(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest('button,input,textarea,select,a,[contenteditable="true"]') !== null
  )
}

/** As the app's review rail does: center the note's text or fallback block in the view. */
function revealCommentSource(placement: ShareCommentPlacement | undefined): boolean {
  const element = shareCommentPlacementElement(placement)
  if (!(element instanceof HTMLElement) || !placement) {
    return false
  }
  revealMarkdownNavigationDetails(element)
  const scroller = element.closest<HTMLElement>('.markdown-preview')
  if (!scroller) {
    return false
  }
  const ranges =
    placement.kind === 'text'
      ? placement.ranges
      : placement.kind === 'unresolved'
        ? placement.anchorRanges
        : undefined
  const first = ranges?.[0]
  const last = ranges?.at(-1)
  const top = (first ?? element).getBoundingClientRect().top
  const bottom = (last ?? element).getBoundingClientRect().bottom
  const view = scroller.getBoundingClientRect()
  scroller.scrollTo({
    top: Math.max(
      0,
      scroller.scrollTop + (top + bottom) / 2 - view.top - scroller.clientHeight / 2
    ),
    behavior: 'smooth'
  })
  return true
}

/** Hover on a card emphasizes the text it is about; a click also brings that text into view. */
export function ShareCommentCardFrame({
  comment,
  className,
  style,
  frameRef,
  children
}: {
  comment: ArtifactShareComment
  className: string
  style?: React.CSSProperties
  frameRef?: React.Ref<HTMLDivElement>
  children: React.ReactNode
}): React.JSX.Element {
  const { activeCommentId, setActiveCommentId, attentionCommentId, flashComment } =
    useShareComments()
  const placements = useShareCommentPlacements()
  const state = [
    activeCommentId === comment.id ? 'is-active' : '',
    attentionCommentId === comment.id ? 'is-attention' : ''
  ]
  return (
    <div
      ref={frameRef}
      {...{ [SHARE_COMMENT_ID_ATTRIBUTE]: comment.id, 'data-share-rail-id': comment.id }}
      className={[className, ...state].filter(Boolean).join(' ')}
      style={style}
      onMouseEnter={() => setActiveCommentId(comment.id)}
      onMouseLeave={() => setActiveCommentId(null)}
      onClick={(event) => {
        event.stopPropagation()
        setActiveCommentId(comment.id)
        if (!isCardControl(event.target) && revealCommentSource(placements.get(comment.id))) {
          flashComment(comment.id)
        }
      }}
    >
      {children}
    </div>
  )
}

export function ShareCommentComposer(): React.JSX.Element {
  const { submit, cancelDraft, draft } = useShareComments()
  return <ReviewCommentComposer submit={submit} cancelDraft={cancelDraft} draft={draft} />
}

/** On narrow pages there is no rail, so the composer and cards follow the block they are on. */
function InlineComments({ block }: { block: HTMLElement | null }): React.JSX.Element | null {
  const { comments } = useShareComments()
  const placements = useShareCommentPlacements()
  const onBlock = (id: string): boolean => {
    const placement = placements.get(id)
    return Boolean(block && placement?.block === block)
  }
  const own = comments.filter((comment) => onBlock(comment.id))
  const composing = onBlock(SHARE_DRAFT_PLACEMENT_ID)
  if (own.length === 0 && !composing) {
    return null
  }
  return (
    <div {...{ [SHARE_COMMENT_CHROME_ATTRIBUTE]: '' }} className="orca-share-inline-comments">
      {composing ? <ShareCommentComposer /> : null}
      {own.map((comment) => (
        <ShareCommentCardFrame
          key={comment.id}
          comment={comment}
          className="markdown-annotation-card"
        >
          <ShareCommentCard comment={comment} />
        </ShareCommentCardFrame>
      ))}
    </div>
  )
}

/** Comments on the whole block; a second press closes the draft it opened. */
function AddCommentButton({ block }: { block: HTMLElement | null }): React.JSX.Element {
  const { draft, startDraft, cancelDraft } = useShareComments()
  const placements = useShareCommentPlacements()
  const draftPlacement = placements.get(SHARE_DRAFT_PLACEMENT_ID)
  const composing =
    draft?.wholeBlock === true &&
    draftPlacement !== undefined &&
    draftPlacement.kind !== 'unresolved' &&
    draftPlacement.block === block
  const label = translate(
    'auto.components.selfHostedArtifacts.shareViewer.addComment',
    'Add comment'
  )
  return (
    <button
      type="button"
      {...{ [SHARE_COMMENT_CHROME_ATTRIBUTE]: '' }}
      className="markdown-annotation-add"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (composing) {
          cancelDraft()
        } else if (block) {
          startDraft(captureShareCommentBlock(block))
        }
      }}
    >
      <Plus className="size-3" />
    </button>
  )
}

function useBlockRange(node: MarkdownPreviewPositionNode | undefined): ShareCommentRange | null {
  const { available } = useShareComments()
  const range = getMarkdownPreviewBlockRange(node)
  return available && range ? range : null
}

function blockAttributes(range: ShareCommentRange): Record<string, string | number> {
  return {
    [SHARE_COMMENT_BLOCK_ATTRIBUTE]: '',
    'data-source-line': range.startLine,
    'data-source-end-line': range.endLine
  }
}

/** The block wrapper the rest of the page finds comments by: its source lines and add button. */
function CommentableBlock({
  range,
  children
}: {
  range: ShareCommentRange
  children: React.ReactNode
}): React.JSX.Element {
  const inline = useContext(ShareCommentInlineContext)
  const [block, setBlock] = useState<HTMLElement | null>(null)
  return (
    // Why tabIndex: on touch screens focusing the block is what reveals its add button.
    <div
      ref={setBlock}
      {...blockAttributes(range)}
      tabIndex={-1}
      className="orca-share-comment-block"
    >
      {children}
      <AddCommentButton block={block} />
      {inline ? <InlineComments block={block} /> : null}
    </div>
  )
}

/** Paragraphs, headings, code and tables gain an add button; their cards live in the rail. */
export function ShareCommentBlock({
  node,
  children
}: {
  node?: MarkdownPreviewPositionNode
  children: React.ReactNode
}): React.JSX.Element {
  const range = useBlockRange(node)
  return range ? <CommentableBlock range={range}>{children}</CommentableBlock> : <>{children}</>
}

const LIST_TAGS = new Set(['ul', 'ol'])
const LOOSE_ITEM_TAGS = new Set(['p', 'pre', 'table', 'blockquote'])

/**
 * A list item's own lines: a tight item with a sub-list owns the lines before it, so its text is
 * commentable while each sub-item stays its own block. Loose items leave it to their paragraphs.
 */
function listItemOwnRange(node: MarkdownPreviewPositionNode | undefined): ShareCommentRange | null {
  const range = getMarkdownPreviewBlockRange(node)
  if (!range || !hasMarkdownPreviewNestedBlock(node)) {
    return range
  }
  const children = node?.children ?? []
  if (children.some((child) => child.tagName && LOOSE_ITEM_TAGS.has(child.tagName))) {
    return null
  }
  const firstList = children.find((child) => child.tagName && LIST_TAGS.has(child.tagName))
  const listLine = firstList?.position?.start?.line
  return typeof listLine === 'number' && listLine > range.startLine
    ? { startLine: range.startLine, endLine: listLine - 1 }
    : null
}

/** List items keep their `<li>`; the wrapper sits inside it. */
export function ShareCommentListItem({
  node,
  children,
  ...props
}: React.ComponentProps<'li'> & {
  node?: MarkdownPreviewPositionNode
}): React.JSX.Element {
  const { available } = useShareComments()
  const range = available ? listItemOwnRange(node) : null
  if (!range) {
    return <li {...props}>{children}</li>
  }
  return (
    <li {...props}>
      <CommentableBlock range={range}>{children}</CommentableBlock>
    </li>
  )
}
