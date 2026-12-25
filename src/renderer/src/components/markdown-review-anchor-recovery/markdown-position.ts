import {
  markdownSpanMatches,
  markdownTextDigest as hash
} from '../../../../shared/markdown-review-anchor-recovery/markdown-span'
import {
  blockDigest,
  describeMarkdownSpan,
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
  repeatedInBlockOnly?: true
  ambiguousAtCapture?: true
  before?: string
  after?: string
  block?: string
  span?: string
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

export function captureMarkdownPosition(
  doc: Doc,
  start: number,
  end: number
): MarkdownPositionEvidence {
  const quote = doc.fullText.slice(start, end)
  if (start < 0 || end > doc.fullText.length || !quote.trim()) {
    return {}
  }
  const range = describeMarkdownSpan(doc, { start, end })
  if (!range) {
    return {}
  }
  const first = doc.fullText.indexOf(quote)
  const last = doc.fullText.lastIndexOf(quote)
  const evidence: MarkdownPositionEvidence = {
    ...range.evidence,
    length: quote.length,
    digest: hash(quote),
    repeated: first !== last
  }
  if (
    evidence.repeated &&
    range.left === range.right &&
    first >= range.left.from &&
    last + quote.length <= range.right.to
  ) {
    evidence.repeatedInBlockOnly = true
  }
  if (
    evidence.repeated &&
    resolveMarkdownPosition(doc, { quote, anchorContext: evidence }).kind === 'ambiguous'
  ) {
    evidence.ambiguousAtCapture = true
  }
  return evidence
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
    for (const index of doc.spans.keys()) {
      const key = blockDigest(doc, index)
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

function classify(
  doc: Doc,
  candidate: Interval,
  evidence: MarkdownPositionEvidence,
  truncated: boolean
) {
  const range = describeMarkdownSpan(doc, candidate)
  if (!range) {
    return 0
  }
  const { evidence: current } = range
  const prefix = Boolean(evidence.prefix && current.prefix.endsWith(evidence.prefix))
  const suffix = Boolean(evidence.suffix && current.suffix.startsWith(evidence.suffix))
  const before = Boolean(evidence.before && current.before === evidence.before)
  const after = Boolean(evidence.after && current.after === evidence.after)
  const block = current.block === evidence.block
  const heading = Boolean(evidence.heading && evidence.heading === current.heading)
  const crossBlock = range.left !== range.right
  if (
    (evidence.heading && current.heading && !heading) ||
    !markdownSpanMatches(evidence, {
      ...current,
      crossBlock,
      truncated,
      prefixMatches: prefix,
      suffixMatches: suffix
    })
  ) {
    return 0
  }
  if (evidence.span && (!evidence.repeated || (evidence.repeatedInBlockOnly && !crossBlock))) {
    return 4
  }
  if (evidence.repeated && evidence.block) {
    // A trimmed excerpt can repeat even across a paragraph boundary. Never overrule complete neighbors.
    if (!block || (evidence.heading && !heading)) {
      return 0
    }
    if (current.before !== evidence.before || current.after !== evidence.after) {
      if (evidence.before || evidence.after || !heading) {
        return 0
      }
      // Older records have only a heading and excerpts. Both must reach outside the block.
      if (
        (evidence.prefix?.length ?? 0) <= candidate.start - range.left.from ||
        (evidence.suffix?.length ?? 0) <= range.right.to - candidate.end
      ) {
        return 0
      }
    }
    const left = evidence.prefix ? prefix : !current.prefix
    const right = evidence.suffix ? suffix : !current.suffix
    return left && right ? 4 : 0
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
  if (evidence.ambiguousAtCapture) {
    return { kind: 'ambiguous' }
  }
  const length = evidence.length ?? quote.length
  if (!quote || (evidence.digest && length === quote.length && hash(quote) !== evidence.digest)) {
    return { kind: 'missing' }
  }
  const candidates = matches(doc, quote, evidence)
  if (!candidates) {
    return { kind: 'ambiguous' }
  }
  const ranked = candidates.map((match) => ({
    ...match,
    rank: classify(doc, match, evidence, length > quote.length)
  }))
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
  if (evidence.span && rank > 0) {
    return { kind: 'ambiguous' }
  }
  const gap = betweenContexts(doc, evidence) ?? neighboringBlocks(doc, evidence)
  if (gap) {
    const inside = ranked.filter(
      (candidate) => candidate.start >= gap.start && candidate.end <= gap.end
    )
    if (!inside.length) {
      return resolveGap(doc, gap, length) ?? { kind: 'missing' }
    }
    if (inside.length === 1 && doc.fullText.slice(gap.start, gap.end).trim().length === length) {
      const match = inside[0]!
      if (match.rank > 0) {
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
