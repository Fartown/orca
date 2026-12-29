import {
  captureMarkdownPosition,
  resolveMarkdownPosition
} from '@/components/markdown-review-anchor-recovery/markdown-position'
import { formatMarkdownReviewCardQuote } from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { fingerprintPayload } from '../../../../../shared/self-hosted-artifacts/html-fingerprint'
import { getRichMarkdownLineRangeFromBlocks } from '@/components/editor/rich-markdown/review/rich-markdown-range-bounds'
import {
  buildMarkdownAnchorDocumentIndex,
  normalizeMarkdownAnchorText,
  type MarkdownAnchorBlock,
  type MarkdownAnchorDocumentIndex
} from '@/components/markdown-review-anchor-recovery/markdown-review-anchor-matcher'
import {
  ARTIFACT_SHARE_COMMENT_LIMITS,
  type ArtifactShareCommentAnchorContext
} from '../../../../../shared/self-hosted-artifacts/artifact-share-comments-contract'
import {
  readShareCommentBlockRange,
  SHARE_COMMENT_BLOCK_SELECTOR,
  SHARE_COMMENT_QUOTE_ATTRIBUTE
} from './share-comment-blocks'
import {
  buildShareCommentTextMap,
  shareCommentTextEnd,
  shareCommentTextRange,
  shareCommentTextStart,
  type ShareCommentTextMap
} from './share-comment-text-map'
import type { ShareCommentDraft } from './share-viewer-comments-state'

/**
 * Where a comment lands: on its selected text, on its block when it quotes nothing, or
 * unresolved. A guessed original line is not a navigation target.
 */
export type ShareCommentPlacement =
  | { kind: 'text'; block: HTMLElement; ranges: Range[]; isEdited: boolean }
  | { kind: 'block'; block: HTMLElement }
  | {
      kind: 'unresolved'
      block: HTMLElement | null
      anchorRanges?: Range[]
      reason: 'ambiguous' | 'missing' | 'deleted' | 'changed' | 'hidden'
    }

export type ShareCommentTarget = Pick<
  ShareCommentDraft,
  'range' | 'quote' | 'anchorContext' | 'wholeBlock'
>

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
  private readonly media = new Map<HTMLElement, string | undefined>()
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

  /** Tells a block without words from others. */
  mediaDigest(block: HTMLElement): string | undefined {
    if (!this.media.has(block)) {
      this.media.set(block, mediaDigest(block))
    }
    return this.media.get(block)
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
          isTable: block.querySelector(':scope > .tableWrapper > table') !== null,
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
  const doc = page.docIndex()
  const first = doc.spanByBlock[firstIndex]
  const last = doc.spanByBlock[lastIndex]
  if (!first || !last) {
    return undefined
  }
  const raw = doc.fullText.slice(first.from + firstStart, last.from + lastEnd)
  const start = first.from + firstStart + raw.length - raw.trimStart().length
  const { prefix, suffix, heading, length, digest, repeated, ...context } = captureMarkdownPosition(
    doc,
    start,
    start + raw.trim().length
  )
  if (!length || !digest || repeated === undefined) {
    return undefined
  }
  return { prefix, suffix, heading, markdown: { ...context, length, digest, repeated } }
}

/** The words from `start` to `end`, with each cell of a table on a line of its own. */
function wordsOf({ text, points }: ShareCommentTextMap, start: number, end: number): string {
  const cellAt = (at: number): Element | null =>
    points[at]?.node.parentElement?.closest('td, th') ?? null
  let words = ''
  for (let at = start; at < end; at += 1) {
    words += points[at] === null && cellAt(at - 1) !== cellAt(at + 1) ? '\n' : text[at]
  }
  return words
}

function excerpt(text: string): string {
  return text
    .slice(0, ARTIFACT_SHARE_COMMENT_LIMITS.quote)
    .replace(/[\uD800-\uDBFF]$/, '')
    .trimEnd()
}

const picturesOf = (block: HTMLElement): HTMLImageElement[] =>
  [...block.querySelectorAll('img')].filter(
    (img) =>
      img.closest(SHARE_COMMENT_BLOCK_SELECTOR) === block &&
      !img.closest('[data-share-comment-chrome]')
  )

/** What a comment on pictures quotes in Orca, where it is found again by it. */
function pictureNames(block: HTMLElement): string {
  const pictures = picturesOf(block)
  return (
    formatMarkdownReviewCardQuote(pictures.map(({ alt }) => alt).join(' ')) ??
    pictures.map((img) => `![](${img.getAttribute('src')})`).join(' ')
  )
}

function mediaDigest(block: HTMLElement): string | undefined {
  const images = picturesOf(block)
  if (images.length) {
    return fingerprintPayload(
      images.map((img) => [img.getAttribute('src'), img.getAttribute('alt')])
    )
  }
  const quote = block.getAttribute(SHARE_COMMENT_QUOTE_ATTRIBUTE)
  return quote ? fingerprintPayload(quote) : undefined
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
    const text = wordsOf(map, start, end).trim()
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
  // Its blocks and cells stay apart for who reads it; to be found again, all space is the same.
  const quote = texts
    .flatMap((text) => text.split('\n'))
    .map(normalizeMarkdownAnchorText)
    .filter(Boolean)
    .join('\n')
  if (!range || !quote) {
    return null
  }
  const anchorContext = collectSurroundingContext(page, firstIndex, firstStart, lastIndex, lastEnd)
  return {
    range,
    quote: excerpt(quote),
    ...(anchorContext ? { anchorContext } : {})
  }
}

/** A note on a whole block, as the app's preview makes it: the block's text is its quote. */
export function captureShareCommentBlock(block: HTMLElement): ShareCommentDraft {
  const words = normalizeMarkdownAnchorText(buildShareCommentTextMap(block).text)
  const image = words ? undefined : mediaDigest(block)
  const quote = words || block.getAttribute(SHARE_COMMENT_QUOTE_ATTRIBUTE) || pictureNames(block)
  const container = block.closest<HTMLElement>('.orca-share-body') ?? block.parentElement
  let anchorContext: ArtifactShareCommentAnchorContext | undefined = image ? { image } : undefined
  if (container) {
    const page = new ShareCommentPage(container)
    const blockIndex = page.blocks.indexOf(block)
    if (words && blockIndex !== -1) {
      const length = page.map(block).text.length
      anchorContext = collectSurroundingContext(page, blockIndex, 0, blockIndex, length)
    }
  }
  return {
    range: readShareCommentBlockRange(block),
    ...(quote ? { quote: excerpt(quote) } : {}),
    ...(anchorContext ? { anchorContext } : {}),
    wholeBlock: true
  }
}

export function placeShareComment(
  page: ShareCommentPage,
  target: ShareCommentTarget
): ShareCommentPlacement {
  const doc = page.docIndex()
  const context = target.anchorContext
  if (!target.quote || context?.image) {
    const isOnItsLines = (block: HTMLElement): boolean => {
      const { startLine, endLine } = readShareCommentBlockRange(block)
      return startLine === target.range.startLine && endLine === target.range.endLine
    }
    const matches = page.blocks.filter(
      (block, i) =>
        !doc.blocks[i]?.text &&
        (context?.image
          ? page.mediaDigest(block) === context.image
          : target.wholeBlock && isOnItsLines(block))
    )
    // Of several drawings or pages that show the same, it is the one still on its lines.
    const [block, ...others] =
      matches.length > 1
        ? matches.filter(
            (each) => each.hasAttribute(SHARE_COMMENT_QUOTE_ATTRIBUTE) && isOnItsLines(each)
          )
        : matches
    if (!block || others.length > 0) {
      return { kind: 'unresolved', block: null, reason: matches.length ? 'ambiguous' : 'missing' }
    }
    return block.closest('details:not([open]), [hidden]')
      ? { kind: 'unresolved', block: block.closest('[hidden]') ? null : block, reason: 'hidden' }
      : { kind: 'block', block }
  }
  const resolved = resolveMarkdownPosition(doc, {
    quote: target.quote,
    anchorContext: {
      prefix: context?.prefix,
      suffix: context?.suffix,
      heading: context?.heading,
      ...context?.markdown
    }
  })
  if (!('segments' in resolved)) {
    return { kind: 'unresolved', block: null, reason: resolved.kind }
  }
  const ranges: Range[] = []
  for (const segment of resolved.segments) {
    const block = page.blocks[segment.blockIndex]
    const range = block && shareCommentTextRange(page.map(block), segment.start, segment.end)
    if (!range) {
      return { kind: 'unresolved', block: null, reason: 'missing' }
    }
    const element = range.startContainer.parentElement
    const closed = element?.closest('details:not([open])')
    if (closed && !element?.closest('summary')) {
      return { kind: 'unresolved', block, reason: 'hidden' }
    }
    if (element?.closest('[hidden]') || block.closest('[hidden]')) {
      return { kind: 'unresolved', block: null, reason: 'hidden' }
    }
    ranges.push(range)
  }
  const first = resolved.segments[0]
  const block = first && page.blocks[first.blockIndex]
  if (!block) {
    return { kind: 'unresolved', block: null, reason: 'missing' }
  }
  return resolved.kind !== 'rewritten'
    ? { kind: 'text', block, ranges, isEdited: resolved.kind === 'edited' }
    : { kind: 'unresolved', block, reason: 'changed', anchorRanges: ranges }
}
