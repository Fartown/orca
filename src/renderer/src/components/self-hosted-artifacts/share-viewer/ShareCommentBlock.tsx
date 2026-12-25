import React, { useContext, useState } from 'react'
import { revealMarkdownNavigationDetails } from '@/components/editor/markdown/navigation/markdown-navigation-details'
import { Plus } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import {
  getMarkdownPreviewBlockRange,
  hasMarkdownPreviewNestedBlock
} from '@/components/editor/markdown-preview/review/markdown-preview-block-model'
import type { MarkdownPreviewPositionNode } from '@/components/editor/markdown-preview/render-tree/markdown-preview-types'
import type { ArtifactShareComment } from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { ShareCommentCard, ShareCommentComposer, formatCommentTime } from './ShareMarkdownComment'
import { captureShareCommentBlock, type ShareCommentPlacement } from './share-comment-anchors'
import {
  SHARE_COMMENT_BLOCK_ATTRIBUTE,
  SHARE_COMMENT_CHROME_ATTRIBUTE,
  SHARE_COMMENT_ID_ATTRIBUTE,
  SHARE_COMMENT_QUOTE_ATTRIBUTE
} from './share-comment-blocks'
import {
  SHARE_DRAFT_PLACEMENT_ID,
  shareCommentPlacementElement,
  useShareCommentPlacements
} from './ShareCommentPlacements'
import { useShareComments, type ShareCommentRange } from './share-viewer-comments-state'

/** True when the page is too narrow for a side rail; cards then sit under their block. */
export const ShareCommentInlineContext = React.createContext(false)

/** A cell has no room for cards: those of the blocks in it are under the table. */
const InTableContext = React.createContext(false)

function isCardControl(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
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
  const placement = placements.get(comment.id)
  const position =
    placement?.kind === 'unresolved' ? placement.reason : placement ? 'exact' : undefined
  const state = [
    activeCommentId === comment.id ? 'is-active' : '',
    attentionCommentId === comment.id ? 'is-attention' : ''
  ]
  return (
    <div
      ref={frameRef}
      data-markdown-position={position}
      title={formatCommentTime(comment.updatedAt ?? comment.createdAt)}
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

/** On narrow pages there is no rail, so the composer and cards follow the block they are on. */
export function InlineComments({
  block,
  isTable = false
}: {
  block: HTMLElement | null
  isTable?: boolean
}): React.JSX.Element | null {
  const { comments } = useShareComments()
  const placements = useShareCommentPlacements()
  const onBlock = (id: string): boolean => {
    const placement = placements.get(id)
    if (!placement) {
      return false
    }
    if (!block) {
      return !placement.block || (placement.kind === 'unresolved' && placement.reason === 'hidden')
    }
    return (
      (isTable ? block.contains(placement.block) : placement.block === block) &&
      !(placement.kind === 'unresolved' && placement.reason === 'hidden')
    )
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
  const { draft, startDraft, cancelDraft, moving, editor } = useShareComments()
  const placements = useShareCommentPlacements()
  const draftPlacement = placements.get(SHARE_DRAFT_PLACEMENT_ID)
  const composing =
    draft?.wholeBlock === true &&
    draftPlacement !== undefined &&
    draftPlacement.kind !== 'unresolved' &&
    draftPlacement.block === block
  const t = useTranslate()
  const label = moving
    ? t('auto.components.selfHostedArtifacts.shareViewer.reselect', 'Change position')
    : t('auto.components.selfHostedArtifacts.shareViewer.addComment', 'Add comment')
  return (
    <button
      type="button"
      {...{ [SHARE_COMMENT_CHROME_ATTRIBUTE]: '' }}
      className="markdown-annotation-add"
      disabled={!!draft && !composing}
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        if (composing) {
          if (!editor?.getState().submitting) {
            cancelDraft()
          }
        } else if (block) {
          startDraft(captureShareCommentBlock(block))
        }
      }}
    >
      <Plus className="size-3" />
    </button>
  )
}

function blockAttributes(
  range: ShareCommentRange,
  quote: string | undefined
): Record<string, string | number | undefined> {
  return {
    [SHARE_COMMENT_BLOCK_ATTRIBUTE]: '',
    [SHARE_COMMENT_QUOTE_ATTRIBUTE]: quote,
    'data-source-line': range.startLine,
    'data-source-end-line': range.endLine
  }
}

/**
 * The block wrapper the rest of the page finds comments by: its source lines and add button. It is
 * there before comments are: wrapping a block later would start over what runs in it.
 */
function CommentableBlock({
  range,
  quote,
  isTable = false,
  children
}: {
  range: ShareCommentRange
  quote?: string
  isTable?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const { available } = useShareComments()
  const isInTable = useContext(InTableContext)
  const inline = useContext(ShareCommentInlineContext) && !isInTable
  const [block, setBlock] = useState<HTMLElement | null>(null)
  return (
    // Why tabIndex: on touch screens focusing the block is what reveals its add button.
    <div
      ref={setBlock}
      {...(available ? { ...blockAttributes(range, quote), tabIndex: -1 } : null)}
      className={available ? 'orca-share-comment-block' : 'contents'}
    >
      {isTable ? <InTableContext value={true}>{children}</InTableContext> : children}
      {available ? <AddCommentButton block={block} /> : null}
      {available && inline ? <InlineComments block={block} isTable={isTable} /> : null}
    </div>
  )
}

/** Paragraphs, headings, code and tables gain an add button; their cards live in the rail. */
export function ShareCommentBlock({
  node,
  quote,
  isTable,
  children
}: {
  node?: MarkdownPreviewPositionNode
  /** What a comment on it quotes when it has no words of its own. */
  quote?: string
  isTable?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const range = getMarkdownPreviewBlockRange(node)
  return range ? (
    <CommentableBlock range={range} quote={quote} isTable={isTable}>
      {children}
    </CommentableBlock>
  ) : (
    <>{children}</>
  )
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
  const range = listItemOwnRange(node)
  if (!range) {
    return <li {...props}>{children}</li>
  }
  return (
    <li {...props}>
      <CommentableBlock range={range}>{children}</CommentableBlock>
    </li>
  )
}
