import type { Range } from '@tanstack/react-virtual'
import type { Nodes, Root } from 'hast'
import {
  MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS,
  type MarkdownPreviewDocument
} from '@/components/editor/markdown-preview/document-worker/markdown-preview-document-types'
import { isWebPageCode } from '../../../shared/markdown-embed-blocks/embed-language'

/** So many pages on either side of what the reader sees are in the document. */
const PAGES_AROUND = 2

export const hasWebPage = (node: Nodes): boolean =>
  isWebPageCode(node) || ('children' in node && node.children.some(hasWebPage))

/** Which blocks of a document have a web page in them. */
export const webPageBlocks = (tree: Root): number[] =>
  tree.children.flatMap((node, index) => (hasWebPage(node) ? [index] : []))

/**
 * The preview only holds the blocks around the window. A page takes longer than those last to start,
 * and moves the document when it does: the next ones are there before their turn.
 */
export function withPagesAround(
  indices: number[],
  { startIndex, endIndex }: Range,
  { webPages = [] }: MarkdownPreviewDocument & { webPages?: readonly number[] }
): number[] {
  const ahead = webPages.filter((index) => index > endIndex).slice(0, PAGES_AROUND)
  const behind = webPages.filter((index) => index < startIndex).slice(-PAGES_AROUND)
  const more = [...ahead, ...behind].filter((index) => !indices.includes(index))
  return more.length === 0
    ? indices
    : [...indices, ...more]
        .slice(0, MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS)
        .toSorted((one, other) => one - other)
}
