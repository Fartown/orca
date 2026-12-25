import type React from 'react'
import {
  getMarkdownPreviewBlockRange,
  hasMarkdownPreviewNestedBlock
} from '@/components/editor/markdown-preview/review/markdown-preview-block-model'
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
