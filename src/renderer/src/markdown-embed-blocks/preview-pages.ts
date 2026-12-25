import type { Range } from '@tanstack/react-virtual'
import type { Nodes, Root } from 'hast'
import { getDiffContentSignature } from '@/components/editor/diff/sections/diff-content-signature'
import {
  MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS,
  type MarkdownPreviewDocument
} from '@/components/editor/markdown-preview/document-worker/markdown-preview-document-types'
import { isWebPageCode } from '../../../shared/markdown-embed-blocks/embed-language'
import { kindOf, liveIn } from './document-blocks'

const signatureOf = (source: string): string =>
  `${source.length}:${getDiffContentSignature(source)}`

/** So many pages on either side of what the reader sees are in the document. */
const PAGES_AROUND = 2

/** What the preview of a long document has to know about its blocks besides their size and place. */
export type PreviewNotes = {
  kinds?: readonly string[]
  /** Which blocks have a web page in them, and which something the reader uses, a page or a board. */
  webPages?: readonly number[]
  live?: readonly number[]
  /** What is live in each of the latter. */
  liveSignatures?: readonly string[]
}

export const hasWebPage = (node: Nodes): boolean =>
  isWebPageCode(node) || ('children' in node && node.children.some(hasWebPage))

export function previewNotes({ children }: Root): Required<PreviewNotes> {
  const live = children.flatMap((node, index) => {
    const sources = liveIn(node)
    return sources.length > 0 ? [{ index, signature: signatureOf(sources.join('\n')) }] : []
  })
  return {
    kinds: children.map((node) => (node.type === 'element' ? kindOf(node) : node.type)),
    webPages: children.flatMap((node, index) => (hasWebPage(node) ? [index] : [])),
    live: live.map(({ index }) => index),
    liveSignatures: live.map(({ signature }) => signature)
  }
}

/**
 * The preview only holds the blocks around the window. A page takes longer than those last to start,
 * and moves the document when it does: the next ones are there before their turn. `held` are there
 * before any other.
 */
export function withPagesAround(
  indices: readonly number[],
  { startIndex, endIndex }: Range,
  { webPages = [] }: MarkdownPreviewDocument & PreviewNotes,
  held: readonly number[]
): number[] {
  const ahead = webPages.filter((index) => index > endIndex).slice(0, PAGES_AROUND)
  const behind = webPages.filter((index) => index < startIndex).slice(-PAGES_AROUND)
  return Array.from(new Set([...held, ...indices, ...ahead, ...behind]))
    .slice(0, MARKDOWN_PREVIEW_MAX_REQUESTED_BLOCKS)
    .toSorted((one, other) => one - other)
}
