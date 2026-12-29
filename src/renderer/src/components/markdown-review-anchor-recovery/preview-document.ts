import { markdownTextDigest } from '../../../../shared/markdown-review-anchor-recovery/markdown-span'
import { buildVisibleTextMap, type TextPoint } from './visible-text-map'
import {
  buildMarkdownAnchorDocumentIndex,
  normalizeMarkdownAnchorText,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-document'
import { captureMarkdownPosition, resolveMarkdownPosition } from './markdown-position'
import type { MarkdownTarget } from './move-markdown-note'

const selector = '[data-annotation-block-key]'
const notWords = `.markdown-annotation-controls,[data-orca-export-hide],${selector}`

const isTable = (el: HTMLElement): boolean =>
  el.querySelector(':scope > table, :scope > .tableWrapper > table') !== null

/** A table and an item of a list have words around the blocks in them; all those of a quote are in its blocks. */
const hasOwnWords = (el: HTMLElement): boolean =>
  !el.querySelector(selector) || el.matches('.markdown-annotation-list-block') || isTable(el)

function content(el: HTMLElement) {
  const { annotationBlockKey: key, annotationQuote: quote } = el.dataset
  const { text, points: chars } = quote
    ? { text: '', points: [] }
    : buildVisibleTextMap(el, (child) => child.matches(notWords))
  return {
    el,
    key,
    quote,
    chars,
    text,
    startLine: Number(el.dataset.sourceLine),
    endLine: Number(el.dataset.sourceEndLine),
    headingText: el.firstElementChild?.matches('h1,h2,h3,h4,h5,h6') ? text : undefined,
    isTable: isTable(el)
  }
}

function visibleOffsets(chars: (TextPoint | null)[], range: Range) {
  const start = chars.findIndex((p) => p && range.comparePoint(p.node, p.offset) >= 0)
  const end = chars.findLastIndex((p) => p && range.comparePoint(p.node, p.offset + 1) <= 0)
  return { start, end }
}

export function previewSelectionQuote(block: Element, range: Range): string | undefined {
  if (!(block instanceof HTMLElement)) {
    return undefined
  }
  const { chars, text } = content(block)
  const { start, end } = visibleOffsets(chars, range)
  return start >= 0 && end >= start ? text.slice(start, end + 1) : ''
}

export function previewDocument(root: HTMLElement) {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>(selector))
    .filter(hasOwnWords)
    .map(content)
  const index = buildMarkdownAnchorDocumentIndex(blocks)
  return { blocks, index, incomplete: !!root.querySelector('[data-markdown-preview-incomplete]') }
}
type Preview = ReturnType<typeof previewDocument>

export function previewRange(view: Preview, segment: MarkdownAnchorSegment) {
  const chars = view.blocks[segment.blockIndex]!.chars
  const first = chars[segment.start],
    last = chars[segment.end - 1]
  if (!first || !last) {
    return null
  }
  const range = document.createRange()
  range.setStart(first.node, first.offset)
  range.setEnd(last.node, last.offset + 1)
  return range
}

type PreviewTarget = MarkdownTarget & {
  /** In the block, for a target in one. */
  offsets?: { start: number; end: number }
  /** Of the last block that has words of the selection. */
  lastKey?: string
}

export function matchesPreviewDraft(
  root: HTMLElement | null,
  blockKey: string,
  target: PreviewTarget
): boolean {
  if (!root || !target.offsets || root.querySelector('[data-markdown-preview-incomplete]')) {
    return false
  }
  const block = Array.from(root.querySelectorAll<HTMLElement>(selector)).find(
    (el) => el.dataset.annotationBlockKey === blockKey && hasOwnWords(el)
  )
  if (!block) {
    return false
  }
  const { text } = content(block)
  return (
    text.slice(target.offsets.start, target.offsets.end) === target.selectedText &&
    markdownTextDigest(text) === target.markdownAnchor?.block
  )
}

/** The lines that a target over several blocks is on now, or null when they say something else. */
export function linesAcross(
  root: HTMLElement | null,
  { selectedText, markdownAnchor }: MarkdownTarget
): { startLine: number; lineNumber: number } | null {
  const view = root && previewDocument(root)
  if (!view || view.incomplete) {
    return null
  }
  const placed = resolveMarkdownPosition(view.index, {
    quote: selectedText,
    anchorContext: markdownAnchor
  })
  const segments = placed.kind === 'exact' ? placed.segments : []
  const [first, last] = [segments[0], segments.at(-1)].map(
    (segment) => segment && view.blocks[segment.blockIndex]
  )
  return first && last ? { startLine: first.startLine, lineNumber: last.endLine } : null
}

export function readMarkdownPreviewSelection(
  root: HTMLElement | null,
  blockKey?: string,
  quote?: string
): PreviewTarget | null {
  if (!root) {
    return null
  }
  const selection = window.getSelection()
  const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null
  const { blocks, index, incomplete } = previewDocument(root)
  if (incomplete) {
    return null
  }
  let blockStart = 0
  let from = -1,
    to = -1,
    startLine = 0,
    lineNumber = 0,
    lastKey: string | undefined
  if (range && root.contains(range.commonAncestorContainer)) {
    for (const span of index.spans) {
      const block = blocks[span.blockIndex]!
      if (
        !range.intersectsNode(block.el) ||
        (blockKey && block.el.dataset.annotationBlockKey !== blockKey)
      ) {
        continue
      }
      const { start, end } = visibleOffsets(block.chars, range)
      if (start === -1 || end < start) {
        continue
      }
      if (from < 0) {
        blockStart = span.from
        from = span.from + start
        startLine = block.startLine
      }
      to = span.from + end + 1
      lineNumber = block.endLine
      lastKey = block.key
    }
  }
  // Chosen before, and no longer selected.
  const chosen = !blockKey && from < 0 ? normalizeMarkdownAnchorText(quote ?? '') : ''
  const at = chosen ? index.fullText.indexOf(chosen) : -1
  if (at !== -1 && !index.fullText.includes(chosen, at + 1)) {
    from = at
    to = at + chosen.length
    const touched = index.spans.filter((span) => span.to > from && span.from < to)
    startLine = blocks[touched[0]!.blockIndex]!.startLine
    lineNumber = blocks[touched.at(-1)!.blockIndex]!.endLine
  }
  if (blockKey && from < 0) {
    const span = index.spans.find(
      (x) => blocks[x.blockIndex]?.el.dataset.annotationBlockKey === blockKey
    )
    if (!span) {
      return null
    }
    const block = blocks[span.blockIndex]!
    const needle = normalizeMarkdownAnchorText(quote ?? '')
    const offset = needle ? block.text.indexOf(needle) : 0
    if (offset < 0 || (needle && offset !== block.text.lastIndexOf(needle))) {
      return null
    }
    blockStart = span.from
    from = span.from + offset
    to = needle ? from + needle.length : span.to
    startLine = block.startLine
    lineNumber = block.endLine
  }
  if (from < 0 || to <= from) {
    return null
  }
  const selectedText = index.fullText.slice(from, to)
  if (quote && normalizeMarkdownAnchorText(quote) !== selectedText) {
    return null
  }
  return {
    ...(blockKey && { offsets: { start: from - blockStart, end: to - blockStart } }),
    lastKey,
    selectedText,
    startLine: startLine === lineNumber ? undefined : startLine,
    lineNumber,
    markdownAnchor: captureMarkdownPosition(index, from, to)
  }
}

/** All of the selected text, when it is on more blocks than one. */
export const selectionOverBlocks = (block: Element): string | undefined =>
  readMarkdownPreviewSelection(block.closest<HTMLElement>('.markdown-preview'))?.selectedText
