import {
  blockLineDistance,
  headingsMatch,
  type MarkdownAnchorBlockSpan,
  type MarkdownAnchorDocumentIndex
} from './markdown-review-anchor-document'
import {
  bigramContainment,
  bigramDiceWithNeedleCounts,
  buildBigramCounts,
  measureTextSimilarity,
  scoreContextAt,
  toLengthPreservingLowerCase
} from '#shared/markdown-review-anchor-recovery/text-similarity'

export type MarkdownFuzzyAnchorMatch = {
  kind: 'fuzzy'
  blockIndex: number
  start: number
  end: number
  score: number
}

const MAX_FUZZY_CANDIDATE_BLOCKS = 12
const MAX_COARSE_WINDOW_STARTS = 256
const MIN_FUZZY_QUOTE_LENGTH = 4
const LONG_FUZZY_QUOTE_THRESHOLD = 8
const FAR_FUZZY_LINE_DISTANCE = 80
const FAR_FUZZY_MIN_SCORE = 0.93

function findBestWindowInBlock(
  blockLower: string,
  quoteLower: string,
  quoteBigrams: ReadonlyMap<string, number>,
  quoteBigramTotal: number
): { start: number; end: number; score: number } | null {
  const quoteLen = quoteLower.length
  const blockLen = blockLower.length
  if (blockLen === 0 || quoteLen === 0) {
    return null
  }
  if (blockLen <= Math.ceil(quoteLen * 1.35)) {
    return {
      start: 0,
      end: blockLen,
      score: measureTextSimilarity(quoteLower, blockLower, quoteBigrams)
    }
  }

  const windowLen = Math.min(blockLen, quoteLen)
  const maxStart = Math.max(0, blockLen - windowLen)
  const step = Math.max(1, Math.floor(quoteLen / 8), Math.ceil(maxStart / MAX_COARSE_WINDOW_STARTS))
  const starts = new Set<number>()
  for (let i = 0; i < blockLen - 1; i += 1) {
    if (quoteBigrams.has(blockLower.slice(i, i + 2))) {
      const aligned = Math.max(0, Math.min(maxStart, i - Math.floor(quoteLen * 0.2)))
      starts.add(Math.min(maxStart, Math.floor(aligned / step) * step))
      starts.add(Math.min(maxStart, Math.floor(i / step) * step))
      if (starts.size >= MAX_COARSE_WINDOW_STARTS) {
        break
      }
    }
  }
  if (starts.size === 0) {
    return null
  }

  let bestStart = 0
  let bestEnd = windowLen
  let bestDice = -1
  for (const start of starts) {
    const end = Math.min(blockLen, start + windowLen)
    const dice = bigramDiceWithNeedleCounts(
      quoteBigrams,
      quoteBigramTotal,
      blockLower.slice(start, end)
    )
    if (dice > bestDice) {
      bestDice = dice
      bestStart = start
      bestEnd = end
    }
  }

  const refineRadius = Math.max(step * 2, Math.floor(quoteLen * 0.25))
  const minOffset = Math.max(0, bestStart - refineRadius)
  const maxOffset = Math.min(blockLen - 1, bestStart + refineRadius)
  const fineStep = Math.max(1, Math.floor(quoteLen / 20))
  const lengths = [
    Math.max(1, Math.floor(quoteLen * 0.8)),
    quoteLen,
    Math.min(blockLen, Math.ceil(quoteLen * 1.25))
  ]

  let bestScore = -1
  let finalStart = bestStart
  let finalEnd = bestEnd
  for (let start = minOffset; start <= maxOffset; start += fineStep) {
    for (const len of lengths) {
      const end = Math.min(blockLen, start + len)
      if (end <= start) {
        continue
      }
      const score = measureTextSimilarity(quoteLower, blockLower.slice(start, end), quoteBigrams)
      if (score > bestScore) {
        bestScore = score
        finalStart = start
        finalEnd = end
      }
    }
  }

  return bestScore > 0 ? { start: finalStart, end: finalEnd, score: bestScore } : null
}

/** Relocates a partially rewritten quote via bigram filtering and sliding-window similarity. */
export function resolveTextFuzzyMatch(
  doc: MarkdownAnchorDocumentIndex,
  quote: string,
  startLine: number,
  endLine: number,
  prefix: string,
  suffix: string,
  heading: string
): MarkdownFuzzyAnchorMatch | null {
  if (quote.length < MIN_FUZZY_QUOTE_LENGTH) {
    return null
  }
  const quoteLower = toLengthPreservingLowerCase(quote)
  const quoteBigrams = buildBigramCounts(quoteLower)
  const quoteBigramTotal = Math.max(0, quoteLower.length - 1)
  if (quoteBigramTotal === 0) {
    return null
  }

  const candidateBlocks: {
    span: MarkdownAnchorBlockSpan
    blockLower: string
    containment: number
    distance: number
    sameHeading: boolean
  }[] = []

  for (const span of doc.spans) {
    const block = doc.blocks[span.blockIndex]!
    const blockLower = doc.fullLower.slice(span.from, span.to)
    const containment = bigramContainment(quoteBigrams, quoteBigramTotal, blockLower)
    if (containment < 0.35) {
      continue
    }
    candidateBlocks.push({
      span,
      blockLower,
      containment,
      distance: blockLineDistance(block, startLine, endLine),
      sameHeading: headingsMatch(doc.sectionHeadings[span.blockIndex], heading)
    })
  }
  if (candidateBlocks.length === 0) {
    return null
  }

  candidateBlocks.sort((left, right) => {
    const leftPriority =
      left.containment + (left.sameHeading ? 0.08 : 0) + 0.04 / (1 + left.distance / 25)
    const rightPriority =
      right.containment + (right.sameHeading ? 0.08 : 0) + 0.04 / (1 + right.distance / 25)
    return rightPriority - leftPriority
  })

  const threshold = quote.length >= LONG_FUZZY_QUOTE_THRESHOLD ? 0.52 : 0.65
  const hasContext = prefix.length > 0 || suffix.length > 0
  let best: {
    blockIndex: number
    start: number
    end: number
    textScore: number
    rank: number
  } | null = null

  for (const candidate of candidateBlocks.slice(0, MAX_FUZZY_CANDIDATE_BLOCKS)) {
    const match = findBestWindowInBlock(
      candidate.blockLower,
      quoteLower,
      quoteBigrams,
      quoteBigramTotal
    )
    if (!match || match.score < threshold) {
      continue
    }
    // Why: with no stored context, a lookalike far from the original lines is more likely another passage than the edited one.
    if (
      !hasContext &&
      !candidate.sameHeading &&
      candidate.distance > FAR_FUZZY_LINE_DISTANCE &&
      match.score < FAR_FUZZY_MIN_SCORE
    ) {
      continue
    }
    const contextBonus = hasContext
      ? scoreContextAt(
          doc.fullText,
          candidate.span.from + match.start,
          candidate.span.from + match.end,
          prefix,
          suffix
        ) * 0.18
      : 0
    const rank =
      match.score +
      contextBonus +
      (candidate.sameHeading ? 0.06 : 0) +
      0.03 / (1 + candidate.distance / 20)
    if (!best || rank > best.rank) {
      best = {
        blockIndex: candidate.span.blockIndex,
        start: match.start,
        end: match.end,
        textScore: match.score,
        rank
      }
    }
  }

  return best
    ? {
        kind: 'fuzzy',
        blockIndex: best.blockIndex,
        start: best.start,
        end: best.end,
        score: best.textScore
      }
    : null
}
