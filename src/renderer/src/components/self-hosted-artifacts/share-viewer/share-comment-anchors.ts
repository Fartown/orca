import { getRichMarkdownLineRangeFromBlocks } from '@/components/editor/rich-markdown/review/rich-markdown-range-bounds'
import {
  buildMarkdownAnchorDocumentIndex,
  normalizeMarkdownAnchorText,
  resolveMarkdownReviewAnchorInIndex,
  type MarkdownAnchorBlock,
  type MarkdownAnchorDocumentIndex
} from '@/components/markdown-review-anchor-recovery/markdown-review-anchor-matcher'
import {
  ARTIFACT_SHARE_COMMENT_LIMITS,
  type ArtifactShareCommentAnchorContext
} from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import { readShareCommentBlockRange, SHARE_COMMENT_BLOCK_SELECTOR } from './share-comment-blocks'
import {
  buildShareCommentTextMap,
  shareCommentTextEnd,
  shareCommentTextRange,
  shareCommentTextStart,
  type ShareCommentTextMap
} from './share-comment-text-map'
import type { ShareCommentDraft } from './share-viewer-comments-state'

/**
 * Where a comment lands: on its exact selected text, on its block when it quotes nothing, or
 * unresolved ("Original text changed") parked near its fuzzy match or closest structural block.
 */
export type ShareCommentPlacement =
  | { kind: 'text'; block: HTMLElement; ranges: Range[] }
  | { kind: 'block'; block: HTMLElement }
  | { kind: 'unresolved'; block: HTMLElement | null; anchorRanges?: Range[] }

export type ShareCommentTarget = Pick<ShareCommentDraft, 'range' | 'quote' | 'anchorContext'>

const HEADING_CHILD_SELECTOR =
  ':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6'

function headingTextForBlock(block: HTMLElement, text: string): string | undefined {
  if (!text) {
    return undefined
  }
  return block.querySelector(HEADING_CHILD_SELECTOR) ? text : undefined
}

/** Blocks share text maps for one layout pass; text maps hold live DOM positions. */
export class ShareCommentPage {
  readonly blocks: HTMLElement[]
  private readonly maps = new Map<HTMLElement, ShareCommentTextMap>()
  private cachedDocIndex: MarkdownAnchorDocumentIndex | null = null

  constructor(body: HTMLElement) {
    this.blocks = [...body.querySelectorAll<HTMLElement>(SHARE_COMMENT_BLOCK_SELECTOR)]
  }

  map(block: HTMLElement): ShareCommentTextMap {
    let map = this.maps.get(block)
    if (!map) {
      map = buildShareCommentTextMap(block)
      this.maps.set(block, map)
    }
    return map
  }

  docIndex(): MarkdownAnchorDocumentIndex {
    if (!this.cachedDocIndex) {
      const anchorBlocks: MarkdownAnchorBlock[] = this.blocks.map((block) => {
        const range = readShareCommentBlockRange(block)
        const text = this.map(block).text
        const headingText = headingTextForBlock(block, text)
        return {
          startLine: range.startLine,
          endLine: range.endLine,
          text,
          hasContent: true,
          ...(headingText ? { headingText } : {})
        }
      })
      this.cachedDocIndex = buildMarkdownAnchorDocumentIndex(anchorBlocks)
    }
    return this.cachedDocIndex
  }
}

/** A note's line range, as the app takes it: from the first block the selection touches to the last. */
function lineRangeOf(blocks: readonly HTMLElement[]): ShareCommentDraft['range'] | null {
  const range = getRichMarkdownLineRangeFromBlocks(blocks.map(readShareCommentBlockRange))
  return range
    ? { startLine: range.startLine ?? range.lineNumber, endLine: range.lineNumber }
    : null
}

function collectSurroundingContext(
  page: ShareCommentPage,
  firstIndex: number,
  firstStart: number,
  lastIndex: number,
  lastEnd: number
): ArtifactShareCommentAnchorContext | undefined {
  const maxContext = ARTIFACT_SHARE_COMMENT_LIMITS.anchorContextText
  let prefix = page.map(page.blocks[firstIndex]!).text.slice(0, firstStart)
  for (let index = firstIndex - 1; index >= 0 && prefix.length < maxContext + 8; index -= 1) {
    const prev = page.map(page.blocks[index]!).text
    if (prev) {
      prefix = prefix ? `${prev} ${prefix}` : prev
    }
  }
  const normalizedPrefix = normalizeMarkdownAnchorText(prefix).slice(-maxContext).trim()

  let suffix = page.map(page.blocks[lastIndex]!).text.slice(lastEnd)
  for (
    let index = lastIndex + 1;
    index < page.blocks.length && suffix.length < maxContext + 8;
    index += 1
  ) {
    const next = page.map(page.blocks[index]!).text
    if (next) {
      suffix = suffix ? `${suffix} ${next}` : next
    }
  }
  const normalizedSuffix = normalizeMarkdownAnchorText(suffix).slice(0, maxContext).trim()

  let heading = ''
  for (let index = firstIndex; index >= 0; index -= 1) {
    const block = page.blocks[index]!
    const candidate = headingTextForBlock(block, page.map(block).text)
    if (candidate) {
      heading = candidate.slice(0, ARTIFACT_SHARE_COMMENT_LIMITS.anchorHeading).trim()
      break
    }
  }

  const context: ArtifactShareCommentAnchorContext = {
    ...(normalizedPrefix ? { prefix: normalizedPrefix } : {}),
    ...(normalizedSuffix ? { suffix: normalizedSuffix } : {}),
    ...(heading ? { heading } : {})
  }
  return Object.keys(context).length > 0 ? context : undefined
}

/** The note a text selection makes: the blocks it touches, its visible text, and surrounding context. */
export function captureShareCommentSelection(
  page: ShareCommentPage,
  selection: Range
): ShareCommentDraft | null {
  const blocks: HTMLElement[] = []
  const texts: string[] = []
  let firstIndex = -1
  let firstStart = 0
  let lastIndex = -1
  let lastEnd = 0

  for (let index = 0; index < page.blocks.length; index += 1) {
    const block = page.blocks[index]!
    if (!selection.intersectsNode(block)) {
      continue
    }
    const map = page.map(block)
    const start = shareCommentTextStart(map, selection.startContainer, selection.startOffset)
    const end = shareCommentTextEnd(map, selection.endContainer, selection.endOffset)
    const text = map.text.slice(start, end).trim()
    if (text) {
      if (firstIndex === -1) {
        firstIndex = index
        firstStart = start
      }
      lastIndex = index
      lastEnd = end
      blocks.push(block)
      texts.push(text)
    }
  }

  const range = lineRangeOf(blocks)
  const quote = normalizeMarkdownAnchorText(texts.join(' '))
  if (!range || !quote) {
    return null
  }
  const anchorContext = collectSurroundingContext(page, firstIndex, firstStart, lastIndex, lastEnd)
  return {
    range,
    quote: quote.slice(0, ARTIFACT_SHARE_COMMENT_LIMITS.quote),
    ...(anchorContext ? { anchorContext } : {})
  }
}

/** A note on a whole block, as the app's preview makes it: the block's text is its quote. */
export function captureShareCommentBlock(block: HTMLElement): ShareCommentDraft {
  const quote = normalizeMarkdownAnchorText(buildShareCommentTextMap(block).text)
  const container = block.closest<HTMLElement>('.orca-share-body') ?? block.parentElement
  let anchorContext: ArtifactShareCommentAnchorContext | undefined
  if (container) {
    const page = new ShareCommentPage(container)
    const blockIndex = page.blocks.indexOf(block)
    if (blockIndex !== -1) {
      const length = page.map(block).text.length
      anchorContext = collectSurroundingContext(page, blockIndex, 0, blockIndex, length)
    }
  }
  return {
    range: readShareCommentBlockRange(block),
    ...(quote ? { quote: quote.slice(0, ARTIFACT_SHARE_COMMENT_LIMITS.quote) } : {}),
    ...(anchorContext ? { anchorContext } : {}),
    wholeBlock: true
  }
}

/**
 * Places a comment via the shared multi-tier anchor matcher:
 * exact match with context disambiguation -> fuzzy relocation -> heading/line/nearest-block park.
 */
export function placeShareComment(
  page: ShareCommentPage,
  target: ShareCommentTarget
): ShareCommentPlacement {
  const resolution = resolveMarkdownReviewAnchorInIndex(page.docIndex(), {
    startLine: target.range.startLine,
    endLine: target.range.endLine,
    quote: target.quote,
    anchorContext: target.anchorContext
  })

  if (resolution.kind === 'exact') {
    const ranges: Range[] = []
    let firstBlock: HTMLElement | null = null
    for (const seg of resolution.segments) {
      const block = page.blocks[seg.blockIndex]
      if (!block) {
        continue
      }
      const range = shareCommentTextRange(page.map(block), seg.start, seg.end)
      if (range) {
        firstBlock ??= block
        ranges.push(range)
      }
    }
    if (firstBlock && ranges.length > 0) {
      return { kind: 'text', block: firstBlock, ranges }
    }
    return { kind: 'unresolved', block: page.blocks[resolution.blockIndex] ?? null }
  }

  if (resolution.kind === 'block') {
    const block = page.blocks[resolution.blockIndex]
    return block ? { kind: 'block', block } : { kind: 'unresolved', block: null }
  }

  if (resolution.kind === 'fuzzy') {
    const block = page.blocks[resolution.blockIndex] ?? null
    if (!block) {
      return { kind: 'unresolved', block: null }
    }
    const range = shareCommentTextRange(page.map(block), resolution.start, resolution.end)
    return {
      kind: 'unresolved',
      block,
      ...(range ? { anchorRanges: [range] } : {})
    }
  }

  if (resolution.kind === 'nearby') {
    return { kind: 'unresolved', block: page.blocks[resolution.blockIndex] ?? null }
  }

  return { kind: 'unresolved', block: null }
}
