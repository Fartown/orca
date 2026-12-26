import { markdownTextDigest } from '../../../../shared/markdown-review-anchor-recovery/markdown-span'
import type { MarkdownPositionEvidence } from './markdown-position'
import type { MarkdownAnchorDocumentIndex } from './markdown-review-anchor-document'

export type Interval = { start: number; end: number }
const limit = 512

/** Every place that says what a comment quotes; null when there are too many to tell. */
export function passagesLike(
  doc: MarkdownAnchorDocumentIndex,
  quote: string,
  evidence: MarkdownPositionEvidence
): Interval[] | null {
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
    if (!long || markdownTextDigest(doc.fullText.slice(start, end)) === evidence.digest) {
      result.push({ start, end })
    }
  }
  return result
}
