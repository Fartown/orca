import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import type { DiffComment } from '../../../../shared/file-review/diff-comment-types'
import { markdownNoteAnchor } from '../../../../shared/markdown-review-anchor-recovery/markdown-note'
import {
  formatMarkdownReviewCardQuote,
  getMarkdownReviewHighlightedText
} from '@/lib/editor/markdown/review-notes/markdown-review-notes'
import { normalizeMarkdownAnchorText } from './markdown-review-anchor-document'
import { resolveMarkdownPosition } from './markdown-position'
import { previewDocument, previewRange } from './preview-document'
import type { MarkdownPositionState } from './review-anchor-position'
import { hiddenMarkdownNode, observeMarkdownVisibility } from './markdown-visibility'
import './preview-positions.css'

type Lines = { startLine: number; endLine: number }
type Placement = { state: MarkdownPositionState; range?: Lines; key?: string }
type Preview = ReturnType<typeof previewDocument>
type Block = Preview['blocks'][number]

const placeOf = ({ startLine, endLine, key }: Block) => ({ range: { startLine, endLine }, key })

const quotesOfBlocks = new WeakMap<HTMLElement, { content: string; quotes: string[] }>()

/** What a note on a block without words may quote: its source, or what its pictures are called. */
function quotesOf({ el, quote, startLine, endLine }: Block, content: string): string[] {
  const known = quotesOfBlocks.get(el)
  if (known?.content === content) {
    return known.quotes
  }
  const names = Array.from(el.querySelectorAll('img'), (image) => image.alt).join(' ')
  const written = getMarkdownReviewHighlightedText(content, { startLine, lineNumber: endLine })
  const quotes = [quote, formatMarkdownReviewCardQuote(names), written].flatMap((text) =>
    text ? [normalizeMarkdownAnchorText(text)] : []
  )
  quotesOfBlocks.set(el, { content, quotes })
  return quotes
}

/**
 * A drawing, a picture or a page is found by what a note on it quotes; of several that show the
 * same, it is the one still on the lines of the note.
 */
function placeWithoutWords(
  view: Preview,
  { selectedText, lineNumber, startLine = lineNumber }: DiffComment,
  content: string
): Placement | null {
  const quote = normalizeMarkdownAnchorText(selectedText ?? '')
  const alike = quote
    ? view.blocks.filter((block) => !block.text && quotesOf(block, content).includes(quote))
    : []
  const block =
    alike.length > 1
      ? alike.find((one) => one.startLine === startLine && one.endLine === lineNumber)
      : alike[0]
  if (!block) {
    return alike.length ? { state: 'ambiguous' } : null
  }
  return hiddenMarkdownNode(block.el, block.el.ownerDocument.body)
    ? { state: 'hidden' }
    : { state: 'exact', ...placeOf(block) }
}

function place(view: Preview, note: DiffComment, marks: Range[], content: string): Placement {
  if (view.incomplete) {
    return { state: 'hidden' }
  }
  const anchorContext = markdownNoteAnchor(note)
  // Only a note on words says what is around them.
  const wordless = anchorContext ? null : placeWithoutWords(view, note, content)
  if (wordless) {
    return wordless
  }
  const result = resolveMarkdownPosition(view.index, { quote: note.selectedText, anchorContext })
  if (!('segments' in result) || !result.segments.length) {
    return (anchorContext && placeWithoutWords(view, note, content)) ?? { state: result.kind }
  }
  const block = view.blocks[result.segments[0]!.blockIndex]!
  const ranges = result.segments.map((seg) => previewRange(view, seg))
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
  if (result.kind === 'exact') {
    for (const range of ranges) {
      if (range) {
        marks.push(range)
      }
    }
  }
  return { state: result.kind, ...placeOf(block) }
}

const highlightName = 'orca-markdown-review-selection'
function mark(ranges: Range[]) {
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
  useLayoutEffect(() => {
    const container = root.current
    if (!enabled || !container || !comments.length) {
      return
    }
    let clearMarks: (() => void) | undefined
    const refresh = () => {
      clearMarks?.()
      const view = previewDocument(container)
      const marks: Range[] = []
      const map = new Map<string, Placement>()
      for (const note of comments) {
        map.set(note.id, place(view, note, marks, content))
      }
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
      clearMarks = mark(marks)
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
  return { positions, commentsForRange }
}
