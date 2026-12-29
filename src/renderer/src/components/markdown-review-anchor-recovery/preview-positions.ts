import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import {
  markdownNoteAnchor,
  type MarkdownNoteAnchor
} from '../../../../shared/markdown-review-anchor-recovery/markdown-note'
import {
  formatMarkdownReviewCardQuote,
  getMarkdownReviewHighlightedText
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { normalizeMarkdownAnchorText } from './markdown-review-anchor-document'
import { resolveMarkdownPosition } from './markdown-position'
import { previewDocument, previewRange } from './preview-document'
import type { MarkdownPositionState } from './review-anchor-position'
import { hiddenMarkdownNode, observeMarkdownVisibility } from './markdown-visibility'
import { pickCopy, wordsAround } from './wordless-copies'
import './preview-positions.css'

type Lines = { startLine: number; endLine: number }
type Placement = { state: MarkdownPositionState; range?: Lines; key?: string }
/** Where a note is drawn: the words it is on, or a block that has none. */
export type PreviewNoteSpot = { element: HTMLElement; ranges: Range[] }
type Preview = ReturnType<typeof previewDocument>
type Block = Preview['blocks'][number]

const placeOf = ({ startLine, endLine, key }: Block) => ({ range: { startLine, endLine }, key })

type Quotes = { content: string; names: string[]; lines?: string }
const quotesOfBlocks = new WeakMap<HTMLElement, Quotes>()

/** What a note on a block without words may quote: its source, or what its pictures are called. */
function quotesOf({ el, quote }: Block, content: string): Quotes {
  const known = quotesOfBlocks.get(el)
  if (known?.content === content) {
    return known
  }
  const pictures = Array.from(el.querySelectorAll('img'), (image) => image.alt).join(' ')
  const names = [quote, formatMarkdownReviewCardQuote(pictures)].flatMap((text) =>
    text ? [normalizeMarkdownAnchorText(text)] : []
  )
  const quotes = { content, names }
  quotesOfBlocks.set(el, quotes)
  return quotes
}

/** As it is written, which a note on a picture without a name quotes. */
function linesOf(block: Block, content: string): string {
  const { startLine, endLine } = block
  const quotes = quotesOf(block, content)
  quotes.lines ??= normalizeMarkdownAnchorText(
    getMarkdownReviewHighlightedText(content, { startLine, lineNumber: endLine })
  )
  return quotes.lines
}

function wordlessBlocks(view: Preview, quoted: string | undefined, content: string): Block[] {
  const quote = normalizeMarkdownAnchorText(quoted ?? '')
  const blocks = quote ? view.blocks.filter(({ text }) => !text) : []
  const named = blocks.filter((block) => quotesOf(block, content).names.includes(quote))
  return named.length > 0 || !/^[!<[]/.test(quote)
    ? named
    : blocks.filter((block) => linesOf(block, content) === quote)
}

const wordsAroundIn =
  ({ blocks, index }: Preview) =>
  (block: Block) =>
    wordsAround(index, blocks.indexOf(block))

/** What tells the block without words that has the key from the others that show the same. */
export function captureCopy(
  root: HTMLElement | null,
  key: string,
  quote: string | undefined,
  content: string
): MarkdownNoteAnchor | undefined {
  const view = root && previewDocument(root)
  if (!view || view.incomplete) {
    return undefined
  }
  const alike = wordlessBlocks(view, quote, content)
  const nth = alike.findIndex((block) => block.key === key)
  return nth !== -1 && alike.length > 1
    ? { copies: { nth, of: alike.length }, ...wordsAroundIn(view)(alike[nth]!) }
    : undefined
}

/** A drawing, a picture or a page is found by what a note on it quotes. */
function placeWithoutWords(
  view: Preview,
  note: DiffComment,
  content: string,
  spots: Map<string, PreviewNoteSpot>
): Placement | null {
  const alike = wordlessBlocks(view, note.selectedText, content)
  if (alike.length === 0) {
    return null
  }
  const { lineNumber, startLine = lineNumber } = note
  const block = pickCopy(
    alike,
    markdownNoteAnchor(note),
    (one) => one.startLine === startLine && one.endLine === lineNumber,
    wordsAroundIn(view)
  )
  if (!block) {
    return { state: 'ambiguous' }
  }
  spots.set(note.id, { element: block.el, ranges: [] })
  return hiddenMarkdownNode(block.el, block.el.ownerDocument.body)
    ? { state: 'hidden' }
    : { state: 'exact', ...placeOf(block) }
}

/** Only a part of a long document is drawn: what is there of a note is found by its line. */
function placeInPart(
  view: Preview,
  note: DiffComment,
  marks: Range[],
  spots: Map<string, PreviewNoteSpot>
): Placement {
  const { lineNumber, startLine = lineNumber } = note
  const at = view.blocks.findLastIndex(
    (block) => block.startLine <= startLine && block.endLine >= startLine
  )
  const block = view.blocks[at]
  const quote = normalizeMarkdownAnchorText(note.selectedText ?? '')
  const start = block && quote ? block.text.indexOf(quote) : -1
  if (!block || (start === -1 && quote && block.text)) {
    return { state: 'hidden' }
  }
  const range =
    start === -1 ? null : previewRange(view, { blockIndex: at, start, end: start + quote.length })
  spots.set(note.id, { element: block.el, ranges: range ? [range] : [] })
  if (range) {
    marks.push(range)
  }
  return { state: 'hidden', key: block.key }
}

function place(
  view: Preview,
  note: DiffComment,
  marks: Range[],
  content: string,
  spots: Map<string, PreviewNoteSpot>
): Placement {
  if (view.incomplete) {
    return placeInPart(view, note, marks, spots)
  }
  const anchorContext = markdownNoteAnchor(note)
  // Only a note on words says what is in them.
  const wordless = anchorContext?.digest ? null : placeWithoutWords(view, note, content, spots)
  if (wordless) {
    return wordless
  }
  const result = resolveMarkdownPosition(view.index, { quote: note.selectedText, anchorContext })
  if (!('segments' in result) || !result.segments.length) {
    return (
      (anchorContext && placeWithoutWords(view, note, content, spots)) ?? { state: result.kind }
    )
  }
  const block = view.blocks[result.segments[0]!.blockIndex]!
  const ranges = result.segments.map((seg) => previewRange(view, seg))
  const isThere = result.kind === 'exact' || result.kind === 'edited'
  if (isThere) {
    spots.set(note.id, { element: block.el, ranges: ranges.filter((range) => range !== null) })
  }
  if (
    ranges.some(
      (range) =>
        !range ||
        !range.getClientRects().length ||
        hiddenMarkdownNode(range.startContainer, block.el.ownerDocument.body) ||
        hiddenMarkdownNode(range.endContainer, block.el.ownerDocument.body)
    )
  ) {
    return { state: 'hidden' }
  }
  if (isThere) {
    for (const range of ranges) {
      if (range) {
        marks.push(range)
      }
    }
  }
  return { state: result.kind, ...placeOf(block) }
}

const openName = 'orca-markdown-review-selection'
const resolvedName = 'orca-markdown-review-resolved'
function mark(highlightName: string, ranges: Range[]) {
  if (!ranges.length || typeof Highlight === 'undefined') {
    return
  }
  const group = CSS.highlights.get(highlightName) ?? new Highlight()
  for (const range of ranges) {
    group.add(range)
  }
  CSS.highlights.set(highlightName, group)
  return () => {
    for (const range of ranges) {
      group.delete(range)
    }
    if (!group.size) {
      CSS.highlights.delete(highlightName)
    }
  }
}

export function usePreviewPositions(
  root: RefObject<HTMLElement | null>,
  comments: DiffComment[],
  content: string,
  enabled: boolean
) {
  const [positions, setPositions] = useState(new Map<string, Placement>())
  const spotsRef = useRef(new Map<string, PreviewNoteSpot>())
  useLayoutEffect(() => {
    const container = root.current
    if (!enabled || !container || !comments.length) {
      return
    }
    let clearMarks: (() => void) | undefined
    const refresh = () => {
      clearMarks?.()
      const view = previewDocument(container)
      const open: Range[] = []
      const resolved: Range[] = []
      const map = new Map<string, Placement>()
      const spots = new Map<string, PreviewNoteSpot>()
      for (const note of comments) {
        map.set(note.id, place(view, note, note.resolved ? resolved : open, content, spots))
      }
      spotsRef.current = spots
      setPositions((previous) => {
        if (previous.size !== map.size) {
          return map
        }
        for (const [id, next] of map) {
          const prior = previous.get(id)
          if (
            prior?.state !== next.state ||
            prior.key !== next.key ||
            prior.range?.startLine !== next.range?.startLine ||
            prior.range?.endLine !== next.range?.endLine
          ) {
            return map
          }
        }
        return previous
      })
      const clearOpen = mark(openName, open)
      const clearResolved = mark(resolvedName, resolved)
      clearMarks = () => {
        clearOpen?.()
        clearResolved?.()
      }
    }
    refresh()
    const stop = observeMarkdownVisibility(container, refresh, true)
    return () => {
      stop()
      clearMarks?.()
    }
  }, [content, root, comments, enabled])
  const commentsForRange = useCallback(
    (range: Lines, key?: string) =>
      comments.filter((note) => {
        const placed = positions.get(note.id)
        return placed && (placed.range ? placed.key === key : range.startLine === 0)
      }),
    [comments, positions]
  )
  const spotOf = useCallback((id: string) => spotsRef.current.get(id), [])
  return { positions, commentsForRange, spotOf }
}
