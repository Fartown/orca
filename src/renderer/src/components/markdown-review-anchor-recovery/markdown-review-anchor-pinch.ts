import {
  blockLineDistance,
  headingsMatch,
  mapFullPointToBlockOffset,
  type MarkdownAnchorDocumentIndex
} from './markdown-review-anchor-document'
import { toLengthPreservingLowerCase } from '#shared/markdown-review-anchor-recovery/text-similarity'
import type { MarkdownFuzzyAnchorMatch } from './markdown-review-anchor-fuzzy'

const MIN_PINCH_ANCHOR_LENGTH = 4
const MIN_SINGLE_SIDE_ANCHOR_LENGTH = 8
const MIN_FAR_UNIQUE_SINGLE_ANCHOR_LENGTH = 16
const SHORT_PAIR_MAX_GAP = 80
const MAX_PAIR_GAP_CEILING = 400

type PinchPair = { start: number; end: number; score: number }

function findAllIndices(haystack: string, needle: string, limit: number): number[] {
  const results: number[] = []
  if (!needle) {
    return results
  }
  let from = 0
  while (results.length < limit) {
    const at = haystack.indexOf(needle, from)
    if (at === -1) {
      break
    }
    results.push(at)
    from = at + 1
  }
  return results
}

function contextAnchorCandidates(value: string, fromRight: boolean, minLength: number): string[] {
  if (value.length < minLength) {
    return []
  }
  const lengths = [32, 20, 12, 8, 6, 4].filter((len) => len >= minLength && len <= value.length)
  if (!lengths.includes(value.length) && value.length <= 32) {
    lengths.unshift(value.length)
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const len of lengths) {
    const piece = (fromRight ? value.slice(-len) : value.slice(0, len)).trim()
    if (piece.length >= minLength && !seen.has(piece)) {
      seen.add(piece)
      out.push(piece)
    }
  }
  return out
}

function findBestPinchPair(
  doc: MarkdownAnchorDocumentIndex,
  prefixAnchors: readonly string[],
  suffixAnchors: readonly string[],
  baseMaxGap: number,
  startLine: number,
  endLine: number,
  heading: string
): PinchPair | null {
  const pEntries = prefixAnchors
    .map((anchor) => ({ anchor, hits: findAllIndices(doc.fullLower, anchor, 40) }))
    .filter((entry) => entry.hits.length > 0)
  const sEntries = suffixAnchors
    .map((anchor) => ({ anchor, hits: findAllIndices(doc.fullLower, anchor, 40) }))
    .filter((entry) => entry.hits.length > 0)
  if (pEntries.length === 0 || sEntries.length === 0) {
    return null
  }

  let bestPair: PinchPair | null = null
  for (const pEntry of pEntries) {
    for (const sEntry of sEntries) {
      const combinedLen = pEntry.anchor.length + sEntry.anchor.length
      // Short anchor pairs (< 12 combined chars) use a tight gap to avoid false matches across paragraphs.
      const maxGap = combinedLen < 12 ? Math.min(baseMaxGap, SHORT_PAIR_MAX_GAP) : baseMaxGap
      for (const pAt of pEntry.hits) {
        const pEnd = pAt + pEntry.anchor.length
        for (const sAt of sEntry.hits) {
          const gap = sAt - pEnd
          if (gap < 0 || gap > maxGap) {
            continue
          }
          const loc = mapFullPointToBlockOffset(doc.spans, pEnd)
          if (!loc) {
            continue
          }
          const distance = blockLineDistance(doc.blocks[loc.blockIndex]!, startLine, endLine)
          const sameHeading = headingsMatch(doc.sectionHeadings[loc.blockIndex], heading)
          const score =
            Math.min(1.5, combinedLen / 20) +
            (sameHeading ? 0.15 : 0) -
            Math.min(distance, 200) * 0.0005
          if (!bestPair || score > bestPair.score) {
            bestPair = { start: pEnd, end: sAt, score }
          }
        }
      }
    }
  }
  return bestPair
}

/** Pinches an edited or deleted quote when both its surrounding prefix and suffix still match. */
export function resolvePairedPinchFuzzyMatch(
  doc: MarkdownAnchorDocumentIndex,
  quote: string,
  startLine: number,
  endLine: number,
  prefix: string,
  suffix: string,
  heading: string
): MarkdownFuzzyAnchorMatch | null {
  if (!prefix || !suffix) {
    return null
  }
  const baseMaxGap = Math.min(MAX_PAIR_GAP_CEILING, Math.max(quote.length * 3 + 40, 120))
  const prefixAnchors = contextAnchorCandidates(
    toLengthPreservingLowerCase(prefix),
    true,
    MIN_PINCH_ANCHOR_LENGTH
  )
  const suffixAnchors = contextAnchorCandidates(
    toLengthPreservingLowerCase(suffix),
    false,
    MIN_PINCH_ANCHOR_LENGTH
  )
  if (prefixAnchors.length === 0 || suffixAnchors.length === 0) {
    return null
  }
  const bestPair = findBestPinchPair(
    doc,
    prefixAnchors,
    suffixAnchors,
    baseMaxGap,
    startLine,
    endLine,
    heading
  )
  if (!bestPair) {
    return null
  }

  const startPoint = mapFullPointToBlockOffset(doc.spans, bestPair.start)
  if (!startPoint) {
    return null
  }
  const endPoint = mapFullPointToBlockOffset(doc.spans, bestPair.end)
  const useEndBlock =
    endPoint !== null &&
    endPoint.blockIndex > startPoint.blockIndex &&
    startPoint.offset >= doc.blocks[startPoint.blockIndex]!.text.length
  const blockIndex = useEndBlock ? endPoint.blockIndex : startPoint.blockIndex
  const block = doc.blocks[blockIndex]!
  let localStart = useEndBlock ? 0 : Math.min(startPoint.offset, Math.max(0, block.text.length - 1))
  const rawEnd = useEndBlock
    ? endPoint.offset
    : endPoint && endPoint.blockIndex === blockIndex
      ? endPoint.offset
      : block.text.length
  let localEnd = Math.min(block.text.length, Math.max(localStart + 1, rawEnd))
  while (localStart < localEnd - 1 && block.text.charAt(localStart) === ' ') {
    localStart += 1
  }
  while (localEnd > localStart + 1 && block.text.charAt(localEnd - 1) === ' ') {
    localEnd -= 1
  }
  return {
    kind: 'fuzzy',
    blockIndex,
    start: localStart,
    end: localEnd,
    score: Math.min(0.95, Math.max(0.7, bestPair.score))
  }
}

type SingleSideCandidate = {
  pos: number
  anchorLen: number
  isPrefix: boolean
  uniqueInDoc: boolean
}

function collectSingleSideCandidates(
  fullLower: string,
  context: string,
  isPrefix: boolean
): SingleSideCandidate[] {
  const candidates = contextAnchorCandidates(
    toLengthPreservingLowerCase(context),
    isPrefix,
    MIN_SINGLE_SIDE_ANCHOR_LENGTH
  )
  for (const anchor of candidates) {
    const hits = findAllIndices(fullLower, anchor, 8)
    if (hits.length > 0) {
      return hits.map((hit) => ({
        pos: isPrefix ? hit + anchor.length : hit,
        anchorLen: anchor.length,
        isPrefix,
        uniqueInDoc: hits.length === 1
      }))
    }
  }
  return []
}

/**
 * Fallback after text fuzzy matching: anchors an edited/deleted quote using one surviving strong
 * prefix or suffix side, advancing across block boundaries cleanly.
 */
export function resolveSingleSidePinchFuzzyMatch(
  doc: MarkdownAnchorDocumentIndex,
  quote: string,
  startLine: number,
  endLine: number,
  prefix: string,
  suffix: string,
  heading: string
): MarkdownFuzzyAnchorMatch | null {
  if (!prefix && !suffix) {
    return null
  }
  const singleCandidates = [
    ...(prefix ? collectSingleSideCandidates(doc.fullLower, prefix, true) : []),
    ...(suffix ? collectSingleSideCandidates(doc.fullLower, suffix, false) : [])
  ]

  let bestSingle: { blockIndex: number; start: number; end: number; rank: number } | null = null
  for (const candidate of singleCandidates) {
    const loc = mapFullPointToBlockOffset(doc.spans, candidate.pos)
    if (!loc) {
      continue
    }
    let blockIndex = loc.blockIndex
    let offset = loc.offset
    if (
      candidate.isPrefix &&
      offset >= doc.blocks[blockIndex]!.text.length &&
      loc.spanIndex + 1 < doc.spans.length
    ) {
      blockIndex = doc.spans[loc.spanIndex + 1]!.blockIndex
      offset = 0
    } else if (!candidate.isPrefix && offset === 0 && loc.spanIndex > 0) {
      const prevSpan = doc.spans[loc.spanIndex - 1]!
      blockIndex = prevSpan.blockIndex
      offset = prevSpan.to - prevSpan.from
    }

    const block = doc.blocks[blockIndex]!
    const distance = blockLineDistance(block, startLine, endLine)
    const sameHeading = headingsMatch(doc.sectionHeadings[blockIndex], heading)
    const strongFarUnique =
      candidate.uniqueInDoc && candidate.anchorLen >= MIN_FAR_UNIQUE_SINGLE_ANCHOR_LENGTH
    if (!strongFarUnique && !sameHeading && distance > 20) {
      continue
    }

    const rawStart = candidate.isPrefix ? offset : Math.max(0, offset - Math.max(1, quote.length))
    const rawEnd = candidate.isPrefix
      ? Math.min(block.text.length, offset + Math.max(1, quote.length))
      : offset
    const localStart = Math.min(Math.max(0, rawStart), Math.max(0, block.text.length - 1))
    const localEnd = Math.min(block.text.length, Math.max(localStart + 1, rawEnd))
    const rank =
      candidate.anchorLen * 2 +
      (candidate.uniqueInDoc ? 12 : 0) +
      (sameHeading ? 20 : 0) -
      Math.min(distance, 200) * 0.2
    if (!bestSingle || rank > bestSingle.rank) {
      bestSingle = { blockIndex, start: localStart, end: localEnd, rank }
    }
  }

  return bestSingle
    ? {
        kind: 'fuzzy',
        blockIndex: bestSingle.blockIndex,
        start: bestSingle.start,
        end: bestSingle.end,
        score: 0.72
      }
    : null
}
