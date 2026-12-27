import type { MarkdownNoteAnchor } from '../../../../shared/markdown-review-anchor-recovery/markdown-note'
import { blockDigest, type MarkdownAnchorDocumentIndex } from './markdown-review-anchor-document'

type WordsAround = Pick<MarkdownNoteAnchor, 'before' | 'after'>

/** The nearest words on both sides of a block that has none of its own. */
export function wordsAround(doc: MarkdownAnchorDocumentIndex, blockIndex: number): WordsAround {
  const next = doc.spans.findIndex((span) => span.blockIndex > blockIndex)
  const last = (next === -1 ? doc.spans.length : next) - 1
  return {
    before: last === -1 ? undefined : blockDigest(doc, last),
    after: next === -1 ? undefined : blockDigest(doc, next)
  }
}

const only = <T>(found: readonly T[]): T | undefined => (found.length === 1 ? found[0] : undefined)

/** Of the blocks that show what a note quotes, the one it is on, or undefined when that is unsure. */
export function pickCopy<T>(
  alike: readonly T[],
  saved: MarkdownNoteAnchor | undefined,
  isOnItsLines: (block: T) => boolean,
  around: (block: T) => WordsAround
): T | undefined {
  const copies = saved?.copies
  if (!copies) {
    return only(alike) ?? only(alike.filter(isOnItsLines))
  }
  const sidesLeft = alike.map((block) => {
    const { before, after } = around(block)
    return Number(before === saved.before) + Number(after === saved.after)
  })
  const withSides = (count: number): T | undefined =>
    only(alike.filter((_, place) => sidesLeft[place] === count))
  return withSides(2) ?? (alike.length === copies.of ? alike[copies.nth] : withSides(1))
}
