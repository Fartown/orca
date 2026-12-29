import {
  markdownSpanMatches,
  markdownTextDigest as hash
} from '../../../../shared/markdown-review-anchor-recovery/markdown-span'
import { editedPassages } from '#shared/markdown-review-anchor-recovery/edited-passage'
import {
  blockDigest,
  describeMarkdownSpan,
  headingsMatch,
  mapFullRangeToSegments,
  normalizeMarkdownAnchorText,
  type MarkdownAnchorDocumentIndex,
  type MarkdownAnchorSegment
} from './markdown-review-anchor-document'
import { passagesLike, type Interval } from './passages-like'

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
  /** `edited` is still the same passage; `rewritten` is only what is in its place now. */
  | { kind: 'exact' | 'edited' | 'rewritten'; segments: MarkdownAnchorSegment[] }
  | { kind: 'ambiguous' | 'deleted' | 'missing' }

type Doc = MarkdownAnchorDocumentIndex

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
    const isBetweenTheSame = current.before === evidence.before && current.after === evidence.after
    if (!isBetweenTheSame) {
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
    if (left && right) {
      return 4
    }
    // An excerpt reaches past the next block, where a change says nothing about this one.
    return isBetweenTheSame && before && after && (prefix || suffix) ? 3 : 0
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

/** What a comment is on after small edits: between the blocks it was between, else under its heading. */
function resolveEdited(
  doc: Doc,
  quote: string,
  evidence: MarkdownPositionEvidence,
  gap: Interval | undefined
): MarkdownPositionResult | undefined {
  if (!evidence.digest || evidence.repeated || (evidence.length ?? 0) > quote.length) {
    return undefined
  }
  const { heading = '' } = evidence
  const blocks = doc.spans.flatMap(({ blockIndex, from, to }, index) => {
    const { isTable } = doc.blocks[blockIndex]!
    if (gap) {
      const [start, end] = [Math.max(from, gap.start), Math.min(to, gap.end)]
      return start < end ? [{ start, end, isTable }] : []
    }
    const above = doc.sectionHeadings[blockIndex]
    if (!(heading ? headingsMatch(above, heading) : !above)) {
      return []
    }
    // What was next to it and still is the same is not it, however alike.
    const digest = blockDigest(doc, index)
    return digest === evidence.before || digest === evidence.after
      ? []
      : [{ start: from, end: to, isTable }]
  })
  const isWholeBlock = evidence.block === evidence.digest
  const [passage, another] = editedPassages(doc.fullText, blocks, quote, isWholeBlock)
  if (another) {
    return { kind: 'ambiguous' }
  }
  if (!passage) {
    return undefined
  }
  const segments = mapFullRangeToSegments(doc.spans, passage.start, passage.end)
  // Only what is around the words changed.
  const isSame = segments.length === 1 && doc.fullText.slice(passage.start, passage.end) === quote
  return { kind: isSame ? 'exact' : 'edited', segments }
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
  const candidates = passagesLike(doc, quote, evidence)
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
      const now = resolveGap(doc, gap, length) ?? { kind: 'missing' }
      return now.kind === 'deleted' ? now : (resolveEdited(doc, quote, evidence, gap) ?? now)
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
  return (
    resolveEdited(doc, quote, evidence, gap) ?? {
      kind:
        candidates.length > 1 || (evidence.repeated && candidates.length > 0)
          ? 'ambiguous'
          : 'missing'
    }
  )
}
