export type MarkdownAnchorBlock = {
  startLine: number
  endLine: number
  /** Normalized visible text whose character indices match the caller's position map. */
  text: string
  /** Set when this block itself is a heading. */
  headingText?: string
  /** Set true for non-text content blocks (images, diagrams, rules); defaults to `text.length > 0`. */
  hasContent?: boolean
}

export type MarkdownAnchorSegment = {
  blockIndex: number
  start: number
  end: number
}

export type MarkdownAnchorBlockSpan = {
  blockIndex: number
  from: number
  to: number
}

export type MarkdownAnchorDocumentIndex = {
  blocks: readonly MarkdownAnchorBlock[]
  spans: MarkdownAnchorBlockSpan[]
  /** Span entry indexed by blockIndex for O(1) lookup, or undefined for empty-text blocks. */
  spanByBlock: (MarkdownAnchorBlockSpan | undefined)[]
  fullText: string
  fullLower: string
  sectionHeadings: (string | undefined)[]
  hasNonEmptyText: boolean
  hasAnyContent: boolean
}

const HEADING_COMPARE_LIMIT = 160

export function normalizeMarkdownAnchorText(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

/**
 * Lowercases text while guaranteeing 1:1 UTF-16 index alignment (skips code units like U+0130
 * whose `.toLowerCase()` expands to multiple code units).
 */
export function toLengthPreservingLowerCase(value: string): string {
  const lower = value.toLowerCase()
  if (lower.length === value.length) {
    return lower
  }
  let out = ''
  for (let index = 0; index < value.length; index += 1) {
    const ch = value.charAt(index)
    const mapped = ch.toLowerCase()
    out += mapped.length === 1 ? mapped : ch
  }
  return out
}

export function headingsMatch(
  sectionHeading: string | undefined,
  expectedHeading: string
): boolean {
  if (!sectionHeading || !expectedHeading) {
    return false
  }
  const actual = toLengthPreservingLowerCase(sectionHeading).slice(0, HEADING_COMPARE_LIMIT).trim()
  const expected = toLengthPreservingLowerCase(expectedHeading)
    .slice(0, HEADING_COMPARE_LIMIT)
    .trim()
  return actual.length > 0 && actual === expected
}

export function buildMarkdownAnchorDocumentIndex(
  blocks: readonly MarkdownAnchorBlock[]
): MarkdownAnchorDocumentIndex {
  const spans: MarkdownAnchorBlockSpan[] = []
  const spanByBlock: (MarkdownAnchorBlockSpan | undefined)[] = []
  const sectionHeadings: (string | undefined)[] = []
  let currentHeading: string | undefined
  let fullText = ''
  let hasNonEmptyText = false
  let hasAnyContent = false

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index]!
    const heading = block.headingText ? normalizeMarkdownAnchorText(block.headingText) : ''
    if (heading) {
      currentHeading = heading
    }
    sectionHeadings.push(currentHeading)
    if (block.hasContent === true || (block.hasContent !== false && block.text.length > 0)) {
      hasAnyContent = true
    }
    if (!block.text) {
      spanByBlock.push(undefined)
      continue
    }
    hasNonEmptyText = true
    if (fullText) {
      fullText += ' '
    }
    const from = fullText.length
    fullText += block.text
    const span: MarkdownAnchorBlockSpan = { blockIndex: index, from, to: fullText.length }
    spans.push(span)
    spanByBlock.push(span)
  }

  return {
    blocks,
    spans,
    spanByBlock,
    fullText,
    fullLower: toLengthPreservingLowerCase(fullText),
    sectionHeadings,
    hasNonEmptyText,
    hasAnyContent
  }
}

function blockContainsLine(block: MarkdownAnchorBlock, line: number): boolean {
  return block.startLine <= line && line <= block.endLine
}

/** Innermost block containing `line` (nested blocks appear after their parent). */
export function findBlockIndexAtLine(blocks: readonly MarkdownAnchorBlock[], line: number): number {
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    if (blockContainsLine(blocks[index]!, line)) {
      return index
    }
  }
  return -1
}

export function findNearestBlockIndex(
  blocks: readonly MarkdownAnchorBlock[],
  line: number
): number {
  if (blocks.length === 0) {
    return -1
  }
  const exact = findBlockIndexAtLine(blocks, line)
  if (exact !== -1) {
    return exact
  }
  let candidate = -1
  for (let index = 0; index < blocks.length; index += 1) {
    if (blocks[index]!.startLine <= line) {
      candidate = index
    } else if (candidate !== -1) {
      break
    }
  }
  return candidate !== -1 ? candidate : 0
}

export function blockLineDistance(
  block: MarkdownAnchorBlock,
  startLine: number,
  endLine: number
): number {
  if (block.endLine < startLine) {
    return startLine - block.endLine
  }
  if (block.startLine > endLine) {
    return block.startLine - endLine
  }
  return 0
}

export function mapFullRangeToSegments(
  spans: readonly MarkdownAnchorBlockSpan[],
  start: number,
  end: number
): MarkdownAnchorSegment[] {
  const segments: MarkdownAnchorSegment[] = []
  for (const span of spans) {
    if (span.to <= start) {
      continue
    }
    if (span.from >= end) {
      break
    }
    const localStart = Math.max(start, span.from) - span.from
    const localEnd = Math.min(end, span.to) - span.from
    if (localStart < localEnd) {
      segments.push({ blockIndex: span.blockIndex, start: localStart, end: localEnd })
    }
  }
  return segments
}

export function mapFullPointToBlockOffset(
  spans: readonly MarkdownAnchorBlockSpan[],
  pos: number
): { spanIndex: number; blockIndex: number; offset: number } | null {
  for (let index = 0; index < spans.length; index += 1) {
    const span = spans[index]!
    if (pos >= span.from && pos <= span.to) {
      return { spanIndex: index, blockIndex: span.blockIndex, offset: pos - span.from }
    }
  }
  for (let index = spans.length - 1; index >= 0; index -= 1) {
    const span = spans[index]!
    if (span.from <= pos) {
      return { spanIndex: index, blockIndex: span.blockIndex, offset: span.to - span.from }
    }
  }
  return spans[0] ? { spanIndex: 0, blockIndex: spans[0].blockIndex, offset: 0 } : null
}
