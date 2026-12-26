import type {
  MarkdownPreviewBlockRange,
  MarkdownPreviewPositionNode
} from '../editor/markdown-preview/render-tree/markdown-preview-types'
import {
  getMarkdownPreviewBlockRange,
  hasMarkdownPreviewNestedBlock
} from '../editor/markdown-preview/review/markdown-preview-block-model'

const LIST_TAGS = new Set(['ul', 'ol'])
const LOOSE_ITEM_TAGS = new Set(['p', 'pre', 'table', 'blockquote'])

/**
 * A list item's own lines: a tight item with a sub-list owns the lines before it, so its text is
 * commentable while each sub-item stays its own block. Loose items leave it to their paragraphs.
 */
export function listItemOwnRange(
  node: MarkdownPreviewPositionNode | undefined
): MarkdownPreviewBlockRange | null {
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
