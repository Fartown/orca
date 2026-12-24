import {
  buildMarkdownAnchorDocumentIndex,
  normalizeMarkdownAnchorText,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-document'
import { captureMarkdownPosition } from './markdown-position'
import type { MarkdownTarget } from './move-markdown-note'

const selector = '[data-annotation-block-key]'
type Point = { node: Text; offset: number }
function content(el: HTMLElement) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const chars: (Point | null)[] = []
  let text = '',
    space = false
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (
      !(n instanceof Text) ||
      n.parentElement?.closest('.markdown-annotation-controls,button,[data-orca-export-hide]')
    ) {
      continue
    }
    if (n.previousSibling instanceof HTMLBRElement) {
      space = true
    }
    for (let i = 0; i < n.length; i++) {
      const ch = n.data.charAt(i)
      if (/\s/.test(ch)) {
        space = true
        continue
      }
      if (space && text) {
        text += ' '
        chars.push(null)
      }
      space = false
      text += ch
      chars.push({ node: n, offset: i })
    }
  }
  return {
    el,
    chars,
    text,
    startLine: Number(el.dataset.sourceLine),
    endLine: Number(el.dataset.sourceEndLine),
    headingText: el.firstElementChild?.matches('h1,h2,h3,h4,h5,h6') ? text : undefined
  }
}

export function previewDocument(root: HTMLElement) {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>(selector))
    .filter((el) => !el.querySelector(selector))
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

export function readMarkdownPreviewSelection(
  root: HTMLElement | null,
  blockKey?: string,
  quote?: string
): MarkdownTarget | null {
  if (!root) {
    return null
  }
  const selection = window.getSelection()
  const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null
  const { blocks, index, incomplete } = previewDocument(root)
  if (incomplete) {
    return null
  }
  let from = -1,
    to = -1,
    startLine = 0,
    lineNumber = 0
  if (range && root.contains(range.commonAncestorContainer)) {
    for (const span of index.spans) {
      const block = blocks[span.blockIndex]!
      if (
        !range.intersectsNode(block.el) ||
        (blockKey && block.el.dataset.annotationBlockKey !== blockKey)
      ) {
        continue
      }
      const start = block.chars.findIndex((p) => p && range.comparePoint(p.node, p.offset) >= 0)
      const end = block.chars.findLastIndex(
        (p) => p && range.comparePoint(p.node, p.offset + 1) <= 0
      )
      if (start === -1 || end < start) {
        continue
      }
      if (from < 0) {
        from = span.from + start
        startLine = block.startLine
      }
      to = span.from + end + 1
      lineNumber = block.endLine
    }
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
    selectedText,
    startLine: startLine === lineNumber ? undefined : startLine,
    lineNumber,
    markdownAnchor: captureMarkdownPosition(index, from, to)
  }
}
