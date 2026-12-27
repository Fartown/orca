import type React from 'react'
import type { Element as HastElement } from 'hast'
import {
  getMarkdownPreviewBlockRange,
  hasMarkdownPreviewNestedBlock
} from '@/components/editor/markdown-preview/review/markdown-preview-block-model'
import { listItemOwnRange } from '@/components/markdown-review-anchor-recovery/list-item-lines'
import type { MarkdownPreviewPositionNode } from '@/components/editor/markdown-preview/render-tree/markdown-preview-types'
import {
  SHARE_COMMENT_BLOCK_ATTRIBUTE,
  SHARE_COMMENT_QUOTE_ATTRIBUTE
} from './share-comment-blocks'
import { useShareComments, type ShareCommentRange } from './share-viewer-comments-state'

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
 * The block wrapper the rest of the page finds comments by: its source lines. It is there before
 * comments are: wrapping a block later would start over what runs in it.
 */
function CommentableBlock({
  range,
  quote,
  children
}: {
  range: ShareCommentRange
  quote?: string
  children: React.ReactNode
}): React.JSX.Element {
  const { available } = useShareComments()
  return (
    <div
      {...(available ? blockAttributes(range, quote) : null)}
      className={available ? 'orca-share-comment-block' : 'contents'}
    >
      {children}
    </div>
  )
}

/** Paragraphs, headings, code, tables and drawings can each have a comment. */
export function ShareCommentBlock({
  node,
  quote,
  children
}: {
  node?: MarkdownPreviewPositionNode
  /** What a comment on it quotes when it has no words of its own. */
  quote?: string
  children: React.ReactNode
}): React.JSX.Element {
  const range = getMarkdownPreviewBlockRange(node)
  return range ? (
    <CommentableBlock range={range} quote={quote}>
      {children}
    </CommentableBlock>
  ) : (
    <>{children}</>
  )
}

type TextTag = 'dd' | 'div' | 'dt' | 'figcaption' | 'summary'

const hasOwnWords = (node: HastElement | undefined): boolean =>
  !hasMarkdownPreviewNestedBlock(node) &&
  Boolean(node?.children.some((child) => child.type === 'text' && child.value.trim()))

/** Words that are in no paragraph: their element stays, and the wrapper sits inside it. */
export function shareCommentText(Tag: TextTag) {
  return function ShareCommentText({
    node,
    children,
    ...props
  }: React.HTMLAttributes<HTMLElement> & { node?: HastElement }): React.JSX.Element {
    const range = hasOwnWords(node) ? getMarkdownPreviewBlockRange(node) : null
    return (
      <Tag {...props}>
        {range ? <CommentableBlock range={range}>{children}</CommentableBlock> : children}
      </Tag>
    )
  }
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
