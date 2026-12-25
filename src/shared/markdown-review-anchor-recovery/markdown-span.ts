import { sha256 } from '../hashing/sha256'

const encoder = new TextEncoder()
function digest(value: string | readonly (number | string)[]): string {
  return Array.from(sha256(encoder.encode(JSON.stringify(value))), (x) =>
    x.toString(16).padStart(2, '0')
  ).join('')
}

export function markdownTextDigest(text: string): string {
  return digest(text)
}

// Flattened text loses paragraph boundaries, even when the number of paragraphs stays the same.
export function markdownSpanDigest(
  startOffset: number,
  endOffset: number,
  blockDigests: readonly string[]
): string {
  return digest([startOffset, endOffset, ...blockDigests])
}

type Neighbors = { before?: string; after?: string }
type SavedSpan = Neighbors & {
  block?: string
  span?: string
  digest?: string
  repeated?: boolean
  repeatedInBlockOnly?: boolean
}
type Candidate = Neighbors & {
  block: string
  span?: string
  crossBlock: boolean
  truncated: boolean
  prefixMatches: boolean
  suffixMatches: boolean
}

export function markdownSpanMatches(saved: SavedSpan, current: Candidate): boolean {
  if (
    (saved.block && current.block !== saved.block) ||
    (saved.span && current.span !== saved.span)
  ) {
    return false
  }
  if (saved.block && !saved.span && current.crossBlock && (!current.truncated || saved.repeated)) {
    return false
  }
  // A matching pair of short excerpts cannot disprove a change to both surrounding paragraphs.
  return !(
    ((saved.block && saved.digest === saved.block) || saved.repeatedInBlockOnly) &&
    saved.before &&
    saved.after &&
    current.before &&
    current.after &&
    current.before !== saved.before &&
    current.after !== saved.after &&
    current.prefixMatches &&
    current.suffixMatches
  )
}
