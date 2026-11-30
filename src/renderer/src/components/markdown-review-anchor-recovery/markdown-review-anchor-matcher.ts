import {
  buildMarkdownAnchorDocumentIndex,
  findBlockIndexAtLine,
  findNearestBlockIndex,
  headingsMatch,
  normalizeMarkdownAnchorText,
  toLengthPreservingLowerCase,
  type MarkdownAnchorBlock,
  type MarkdownAnchorDocumentIndex
} from './markdown-review-anchor-document'
import {
  resolveExactAnchorMatch,
  type MarkdownExactAnchorMatch
} from './markdown-review-anchor-exact'
import {
  resolveTextFuzzyMatch,
  type MarkdownFuzzyAnchorMatch
} from './markdown-review-anchor-fuzzy'
import {
  resolvePairedPinchFuzzyMatch,
  resolveSingleSidePinchFuzzyMatch
} from './markdown-review-anchor-pinch'
import { bigramDice } from './markdown-review-anchor-similarity'

export {
  buildMarkdownAnchorDocumentIndex,
  normalizeMarkdownAnchorText,
  type MarkdownAnchorBlock,
  type MarkdownAnchorDocumentIndex,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-document'

export type MarkdownAnchorContext = {
  /** Normalized visible text immediately before the selection. */
  prefix?: string
  /** Normalized visible text immediately after the selection. */
  suffix?: string
  /** Normalized text of the nearest preceding heading when the comment was created. */
  heading?: string
}

export type MarkdownAnchorTarget = {
  startLine?: number
  endLine: number
  quote?: string
  anchorContext?: MarkdownAnchorContext
}

export type MarkdownAnchorResolution =
  | MarkdownExactAnchorMatch
  | {
      kind: 'block'
      blockIndex: number
    }
  | MarkdownFuzzyAnchorMatch
  | {
      kind: 'nearby'
      blockIndex: number
      reason: 'heading' | 'line-block' | 'nearest-block'
    }
  | {
      kind: 'empty'
    }

function findMatchingHeadingBlock(
  blocks: readonly MarkdownAnchorBlock[],
  expectedHeading: string,
  targetEndLine: number
): number {
  if (!expectedHeading) {
    return -1
  }
  const expectedLower = toLengthPreservingLowerCase(expectedHeading)
  let bestIndex = -1
  let bestRank = -1
  for (let index = 0; index < blocks.length; index += 1) {
    const raw = blocks[index]!.headingText
    if (!raw) {
      continue
    }
    const normalized = normalizeMarkdownAnchorText(raw)
    if (!normalized) {
      continue
    }
    const similarity = headingsMatch(normalized, expectedHeading)
      ? 1
      : bigramDice(expectedLower, toLengthPreservingLowerCase(normalized))
    if (similarity < 0.7) {
      continue
    }
    const distance = Math.abs(blocks[index]!.startLine - targetEndLine)
    const rank = similarity * 10 - Math.min(distance, 500) * 0.001
    if (rank > bestRank) {
      bestRank = rank
      bestIndex = index
    }
  }
  return bestIndex
}

function resolveNearbyBlock(
  doc: MarkdownAnchorDocumentIndex,
  endLine: number,
  heading: string
): Extract<MarkdownAnchorResolution, { kind: 'nearby' | 'empty' }> {
  if (doc.blocks.length === 0 || !doc.hasAnyContent) {
    return { kind: 'empty' }
  }

  const headingIndex = findMatchingHeadingBlock(doc.blocks, heading, endLine)
  if (headingIndex !== -1) {
    let sectionEnd = headingIndex
    for (let index = headingIndex + 1; index < doc.blocks.length; index += 1) {
      if (doc.blocks[index]!.headingText) {
        break
      }
      sectionEnd = index
    }
    const sectionBlocks = doc.blocks.slice(headingIndex, sectionEnd + 1)
    const sectionStartLine = sectionBlocks[0]!.startLine
    const sectionEndLine = sectionBlocks.at(-1)!.endLine
    if (endLine >= sectionStartLine && endLine <= sectionEndLine) {
      const nearestInSection = findNearestBlockIndex(sectionBlocks, endLine)
      if (nearestInSection !== -1) {
        return { kind: 'nearby', blockIndex: headingIndex + nearestInSection, reason: 'heading' }
      }
    }
    const fallbackIndex = sectionEnd > headingIndex ? headingIndex + 1 : headingIndex
    return { kind: 'nearby', blockIndex: fallbackIndex, reason: 'heading' }
  }

  const lineBlockIndex = findBlockIndexAtLine(doc.blocks, endLine)
  if (lineBlockIndex !== -1) {
    return { kind: 'nearby', blockIndex: lineBlockIndex, reason: 'line-block' }
  }

  const nearestIndex = findNearestBlockIndex(doc.blocks, endLine)
  return nearestIndex !== -1
    ? { kind: 'nearby', blockIndex: nearestIndex, reason: 'nearest-block' }
    : { kind: 'empty' }
}

/**
 * Multi-tier Markdown comment anchor resolution using a prebuilt document index:
 * 1. Exact quote match (local home-window first) with context/heading/line-proximity disambiguation.
 * 2. Paired prefix+suffix pinch -> bigram+LCS text fuzzy match -> single-side pinch fallback.
 * 3. Structural nearby fallback by section heading, original line block, or nearest block.
 * 4. Empty fallback only when the document has no content blocks.
 */
export function resolveMarkdownReviewAnchorInIndex(
  doc: MarkdownAnchorDocumentIndex,
  target: MarkdownAnchorTarget
): MarkdownAnchorResolution {
  const endLine = Math.max(1, target.endLine)
  const startLine = Math.max(1, Math.min(endLine, target.startLine ?? endLine))
  const quote = normalizeMarkdownAnchorText(target.quote ?? '')
  const prefix = normalizeMarkdownAnchorText(target.anchorContext?.prefix ?? '')
  const suffix = normalizeMarkdownAnchorText(target.anchorContext?.suffix ?? '')
  const heading = normalizeMarkdownAnchorText(target.anchorContext?.heading ?? '')
  const homeBlockIndex = findBlockIndexAtLine(doc.blocks, endLine)

  if (!quote) {
    if (homeBlockIndex !== -1 && doc.hasAnyContent) {
      return { kind: 'block', blockIndex: homeBlockIndex }
    }
    return resolveNearbyBlock(doc, endLine, heading)
  }

  if (!doc.hasNonEmptyText) {
    return resolveNearbyBlock(doc, endLine, heading)
  }

  const exact = resolveExactAnchorMatch(
    doc,
    quote,
    startLine,
    endLine,
    homeBlockIndex,
    prefix,
    suffix,
    heading
  )
  if (exact) {
    return exact
  }

  const pairedPinch = resolvePairedPinchFuzzyMatch(
    doc,
    quote,
    startLine,
    endLine,
    prefix,
    suffix,
    heading
  )
  if (pairedPinch) {
    return pairedPinch
  }

  const fuzzy = resolveTextFuzzyMatch(doc, quote, startLine, endLine, prefix, suffix, heading)
  if (fuzzy) {
    return fuzzy
  }

  const singlePinch = resolveSingleSidePinchFuzzyMatch(
    doc,
    quote,
    startLine,
    endLine,
    prefix,
    suffix,
    heading
  )
  if (singlePinch) {
    return singlePinch
  }

  return resolveNearbyBlock(doc, endLine, heading)
}

export function resolveMarkdownReviewAnchor(
  blocks: readonly MarkdownAnchorBlock[],
  target: MarkdownAnchorTarget
): MarkdownAnchorResolution {
  return resolveMarkdownReviewAnchorInIndex(buildMarkdownAnchorDocumentIndex(blocks), target)
}
