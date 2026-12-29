import {
  blockLineDistance,
  findNearestBlockIndex,
  headingsMatch,
  mapFullRangeToSegments,
  type MarkdownAnchorDocumentIndex,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-document'
import { scoreContextAt } from '#shared/markdown-review-anchor-recovery/text-similarity'

export type MarkdownExactAnchorMatch = {
  kind: 'exact'
  blockIndex: number
  segments: MarkdownAnchorSegment[]
}

const MAX_EXACT_CANDIDATES = 200
const LOCAL_EXACT_BLOCK_RADIUS = 3

type ExactCandidate = {
  at: number
  segments: MarkdownAnchorSegment[]
  blockIndex: number
  inHomeBlock: boolean
  lineDistance: number
  headingMatch: boolean
  contextScore: number
}

function collectExactCandidatesInRange(
  doc: MarkdownAnchorDocumentIndex,
  quote: string,
  rangeFrom: number,
  rangeTo: number,
  limit: number,
  seenStarts: Set<number>,
  out: ExactCandidate[],
  params: {
    startLine: number
    endLine: number
    homeBlockIndex: number
    prefix: string
    suffix: string
    heading: string
    hasContext: boolean
  }
): void {
  let searchFrom = Math.max(0, rangeFrom)
  const maxStart = Math.min(doc.fullText.length - quote.length, rangeTo)
  while (out.length < limit && searchFrom <= maxStart) {
    const at = doc.fullText.indexOf(quote, searchFrom)
    if (at === -1 || at > maxStart) {
      break
    }
    searchFrom = at + 1
    if (seenStarts.has(at)) {
      continue
    }
    const segments = mapFullRangeToSegments(doc.spans, at, at + quote.length)
    if (segments.length === 0) {
      continue
    }
    seenStarts.add(at)
    const blockIndex = segments[0]!.blockIndex
    let minDistance = Infinity
    let inHomeBlock = false
    for (const seg of segments) {
      if (seg.blockIndex === params.homeBlockIndex) {
        inHomeBlock = true
      }
      const distance = blockLineDistance(
        doc.blocks[seg.blockIndex]!,
        params.startLine,
        params.endLine
      )
      if (distance < minDistance) {
        minDistance = distance
      }
    }
    const headingMatch = segments.some((seg) =>
      headingsMatch(doc.sectionHeadings[seg.blockIndex], params.heading)
    )
    const contextScore = params.hasContext
      ? scoreContextAt(doc.fullText, at, at + quote.length, params.prefix, params.suffix)
      : 0
    out.push({
      at,
      segments,
      blockIndex,
      inHomeBlock,
      lineDistance: minDistance,
      headingMatch,
      contextScore
    })
  }
}

/** Finds exact quote matches, checking around the original line first so earlier repeats never crowd it out. */
export function resolveExactAnchorMatch(
  doc: MarkdownAnchorDocumentIndex,
  quote: string,
  startLine: number,
  endLine: number,
  homeBlockIndex: number,
  prefix: string,
  suffix: string,
  heading: string
): MarkdownExactAnchorMatch | null {
  const candidates: ExactCandidate[] = []
  const seenStarts = new Set<number>()
  const hasContext = prefix.length > 0 || suffix.length > 0
  const params = { startLine, endLine, homeBlockIndex, prefix, suffix, heading, hasContext }

  const pivotIndex =
    homeBlockIndex !== -1 ? homeBlockIndex : findNearestBlockIndex(doc.blocks, endLine)
  if (pivotIndex !== -1) {
    const firstIdx = Math.max(0, pivotIndex - LOCAL_EXACT_BLOCK_RADIUS)
    const lastIdx = Math.min(doc.blocks.length - 1, pivotIndex + LOCAL_EXACT_BLOCK_RADIUS)
    let localFrom = Infinity
    let localTo = -1
    for (let index = firstIdx; index <= lastIdx; index += 1) {
      const span = doc.spanByBlock[index]
      if (span) {
        localFrom = Math.min(localFrom, span.from)
        localTo = Math.max(localTo, span.to)
      }
    }
    if (localTo >= localFrom) {
      collectExactCandidatesInRange(
        doc,
        quote,
        Math.max(0, localFrom - quote.length),
        localTo,
        MAX_EXACT_CANDIDATES,
        seenStarts,
        candidates,
        params
      )
    }
  }

  collectExactCandidatesInRange(
    doc,
    quote,
    0,
    doc.fullText.length,
    MAX_EXACT_CANDIDATES,
    seenStarts,
    candidates,
    params
  )

  if (candidates.length === 0) {
    return null
  }
  if (candidates.length === 1) {
    const only = candidates[0]!
    return { kind: 'exact', blockIndex: only.blockIndex, segments: only.segments }
  }

  candidates.sort((left, right) => {
    if (hasContext) {
      const leftScore =
        left.contextScore * 100 +
        (left.headingMatch ? 12 : 0) +
        (left.inHomeBlock ? 10 : 0) -
        Math.min(left.lineDistance, 500) * 0.05
      const rightScore =
        right.contextScore * 100 +
        (right.headingMatch ? 12 : 0) +
        (right.inHomeBlock ? 10 : 0) -
        Math.min(right.lineDistance, 500) * 0.05
      if (Math.abs(leftScore - rightScore) > 0.001) {
        return rightScore - leftScore
      }
    } else {
      if (left.inHomeBlock !== right.inHomeBlock) {
        return left.inHomeBlock ? -1 : 1
      }
      if (left.headingMatch !== right.headingMatch) {
        return left.headingMatch ? -1 : 1
      }
      if (left.lineDistance !== right.lineDistance) {
        return left.lineDistance - right.lineDistance
      }
    }
    if (left.lineDistance !== right.lineDistance) {
      return left.lineDistance - right.lineDistance
    }
    return left.at - right.at
  })

  const best = candidates[0]!
  return { kind: 'exact', blockIndex: best.blockIndex, segments: best.segments }
}
