import { sha256 } from '../../../../shared/hashing/sha256'
import {
  mapFullRangeToSegments,
  normalizeMarkdownAnchorText,
  type MarkdownAnchorDocumentIndex,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-document'

export type MarkdownPositionEvidence = {
  prefix?: string
  suffix?: string
  heading?: string
  repeated?: boolean
  before?: string
  after?: string
  block?: string
  length?: number
  digest?: string
}

type Target = {
  quote?: string
  anchorContext?: MarkdownPositionEvidence
  startLine?: number
  endLine?: number
}
export type MarkdownPositionResult =
  | { kind: 'exact' | 'rewritten'; segments: MarkdownAnchorSegment[] }
  | { kind: 'ambiguous' | 'deleted' | 'missing' }

type Doc = MarkdownAnchorDocumentIndex
type Interval = { start: number; end: number }
const limit = 512
const encoder = new TextEncoder()
function hash(text: string): string {
  return Array.from(sha256(encoder.encode(JSON.stringify(text))), (x) =>
    x.toString(16).padStart(2, '0')
  ).join('')
}

function describe(doc: Doc, { start, end }: Interval) {
  const first = doc.spans.findIndex((span) => span.to > start)
  const last = doc.spans.findIndex((span) => span.to >= end)
  if (first === -1 || last < first) {
    return undefined
  }
  const left = doc.spans[first]!
  const right = doc.spans[last]!
  const adjacent = (index: number) => {
    const span = doc.spans[index]
    return span ? hash(doc.blocks[span.blockIndex]!.text) : undefined
  }
  return {
    prefix: doc.fullText.slice(Math.max(0, start - 64), start).trim(),
    suffix: doc.fullText.slice(end, end + 64).trim(),
    heading: doc.sectionHeadings[left.blockIndex]?.slice(0, 160).trim(),
    block: hash(doc.fullText.slice(left.from, right.to)),
    before: adjacent(first - 1),
    after: adjacent(last + 1)
  }
}

export function captureMarkdownPosition(
  doc: Doc,
  start: number,
  end: number
): MarkdownPositionEvidence {
  const quote = doc.fullText.slice(start, end)
  if (start < 0 || end > doc.fullText.length || !quote.trim()) {
    return {}
  }
  return {
    ...describe(doc, { start, end }),
    length: quote.length,
    digest: hash(quote),
    repeated: doc.fullText.indexOf(quote) !== doc.fullText.lastIndexOf(quote)
  }
}

function uniqueIndex(text: string, needle: string): number {
  const index = text.indexOf(needle)
  return index !== -1 && !text.includes(needle, index + 1) ? index : -1
}

const documents = new WeakMap<Doc, Map<string, number>>()
function neighboringBlocks(doc: Doc, evidence: MarkdownPositionEvidence): Interval | undefined {
  if (!evidence.before || !evidence.after) {
    return
  }
  let indices = documents.get(doc)
  if (!indices) {
    indices = new Map()
    for (const [index, span] of doc.spans.entries()) {
      const key = hash(doc.blocks[span.blockIndex]!.text)
      indices.set(key, indices.has(key) ? -1 : index)
    }
    documents.set(doc, indices)
  }
  const before = indices.get(evidence.before) ?? -1
  const after = indices.get(evidence.after) ?? -1
  if (before < 0 || after <= before) {
    return
  }
  if (
    after === before + 1 ||
    (after === before + 2 && evidence.digest && evidence.block === evidence.digest)
  ) {
    return { start: doc.spans[before]!.to, end: doc.spans[after]!.from }
  }
  return undefined
}

function betweenContexts(doc: Doc, evidence: MarkdownPositionEvidence): Interval | undefined {
  const prefix = normalizeMarkdownAnchorText(evidence.prefix ?? '')
  const suffix = normalizeMarkdownAnchorText(evidence.suffix ?? '')
  if (prefix.length < 4 || suffix.length < 4 || prefix === suffix) {
    return
  }
  const left = uniqueIndex(doc.fullText, prefix)
  const right = uniqueIndex(doc.fullText, suffix)
  if (left < 0 || right < left + prefix.length) {
    return
  }
  return { start: left + prefix.length, end: right }
}

function resolveGap(
  doc: Doc,
  gap: Interval,
  expectedLength: number
): MarkdownPositionResult | undefined {
  const content = doc.fullText.slice(gap.start, gap.end).trim()
  if (!content) {
    return { kind: 'deleted' }
  }
  if (content.length > Math.max(256, expectedLength * 4)) {
    return
  }
  const segments = mapFullRangeToSegments(doc.spans, gap.start, gap.end)
  if (segments.length === 1) {
    return { kind: 'rewritten', segments }
  }
  return undefined
}

function matches(doc: Doc, quote: string, evidence: MarkdownPositionEvidence): Interval[] | null {
  const long = evidence.length !== undefined && evidence.length > quote.length
  const needle = quote
  const length = evidence.length ?? quote.length
  if (
    !needle ||
    length < quote.length ||
    length > doc.fullText.length ||
    (long && !evidence.digest)
  ) {
    return []
  }
  const result: Interval[] = []
  let scanned = 0
  for (
    let start = doc.fullText.indexOf(needle);
    start !== -1;
    start = doc.fullText.indexOf(needle, start + 1)
  ) {
    if (++scanned > limit || scanned * length > 16_000_000) {
      return null
    }
    const end = start + length
    if (end > doc.fullText.length) {
      break
    }
    if (!long || hash(doc.fullText.slice(start, end)) === evidence.digest) {
      result.push({ start, end })
    }
  }
  return result
}

function classify(doc: Doc, candidate: Interval, evidence: MarkdownPositionEvidence) {
  const current = describe(doc, candidate)
  if (!current) {
    return 0
  }
  const prefix = Boolean(evidence.prefix && current.prefix.endsWith(evidence.prefix))
  const suffix = Boolean(evidence.suffix && current.suffix.startsWith(evidence.suffix))
  const before = Boolean(evidence.before && current.before === evidence.before)
  const after = Boolean(evidence.after && current.after === evidence.after)
  const block = current.block === evidence.block
  const heading = Boolean(evidence.heading && evidence.heading === current.heading)
  if (evidence.heading && current.heading && !heading) {
    return 0
  }
  if (evidence.repeated && evidence.block) {
    const sameNeighbors = current.before === evidence.before && current.after === evidence.after
    if (block && sameNeighbors && (prefix || suffix || evidence.digest === evidence.block)) {
      return 4
    }
    // Context entirely inside a repeated paragraph says nothing about which copy survived.
    const span = doc.spans.find((s) => s.from <= candidate.start && s.to >= candidate.end)
    if (span && candidate.start - span.from >= 64 && span.to - candidate.end >= 64) {
      return 0
    }
    if (!block) {
      return 0
    }
  }
  if (prefix && suffix) {
    return 3
  }
  if (block && before && after && (prefix || suffix || evidence.digest === evidence.block)) {
    return 3
  }
  if (
    (prefix && !evidence.suffix && !current.suffix) ||
    (suffix && !evidence.prefix && !current.prefix)
  ) {
    return 3
  }
  if (heading && block && (prefix || suffix || before || after)) {
    return 2
  }
  if (block && (prefix || suffix)) {
    return 2
  }
  if (!evidence.repeated && (block || (!evidence.block && !evidence.prefix && !evidence.suffix))) {
    return 1
  }
  return 0
}

export function resolveMarkdownPosition(doc: Doc, target: Target): MarkdownPositionResult {
  const quote = normalizeMarkdownAnchorText(target.quote ?? '')
  const evidence = target.anchorContext ?? {}
  const length = evidence.length ?? quote.length
  if (!quote || (evidence.digest && length === quote.length && hash(quote) !== evidence.digest)) {
    return { kind: 'missing' }
  }
  const candidates = matches(doc, quote, evidence)
  if (!candidates) {
    return { kind: 'ambiguous' }
  }
  const ranked = candidates.map((match) => ({ ...match, rank: classify(doc, match, evidence) }))
  const rank = Math.max(0, ...ranked.map((x) => x.rank))
  const winners = ranked.filter((x) => x.rank === rank)
  const chosen = winners.length === 1 ? winners[0] : undefined
  const exact = (match: Interval): MarkdownPositionResult => ({
    kind: 'exact',
    segments: mapFullRangeToSegments(doc.spans, match.start, match.end)
  })
  if (chosen && (rank >= 3 || (rank > 0 && candidates.length === 1 && !evidence.repeated))) {
    return exact(chosen)
  }
  const gap = betweenContexts(doc, evidence) ?? neighboringBlocks(doc, evidence)
  if (gap) {
    const inside = candidates.filter(
      (candidate) => candidate.start >= gap.start && candidate.end <= gap.end
    )
    if (!inside.length) {
      return resolveGap(doc, gap, length) ?? { kind: 'missing' }
    }
    if (inside.length === 1 && doc.fullText.slice(gap.start, gap.end).trim().length === length) {
      const match = inside[0]!
      if (classify(doc, match, evidence) > 0) {
        return exact(match)
      }
    }
  }
  if (chosen && rank >= 2 && !evidence.repeated) {
    return exact(chosen)
  }
  return {
    kind:
      candidates.length > 1 || (evidence.repeated && candidates.length > 0)
        ? 'ambiguous'
        : 'missing'
  }
}
