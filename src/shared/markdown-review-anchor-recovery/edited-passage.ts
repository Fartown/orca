import { measureTextSimilarity, toLengthPreservingLowerCase } from './text-similarity'

export type Passage = { start: number; end: number }
export type PassageBlock = Passage & { isTable?: boolean }

/** From here on, words are taken for the same passage with a few of them changed. */
const ALIKE = 0.8
/** Shorter quotes are like too much else. */
const SHORTEST = 8
/** What one search may cost, as it runs again whenever the text changes. */
const MOST_STEPS = 4_000_000
const MOST_TRIES = 8

/** For each place in `text`, the fewest edits that turn `quote` into a passage that ends there, and its start. */
function closestEndings(text: string, quote: string) {
  const edits = new Int32Array(text.length + 1).fill(quote.length)
  const starts = new Int32Array(text.length + 1)
  const cost = Int32Array.from({ length: quote.length + 1 }, (_, index) => index)
  const from = new Int32Array(quote.length + 1)
  for (let end = 1; end <= text.length; end += 1) {
    const letter = text.charCodeAt(end - 1)
    let diagonal = 0
    let diagonalFrom = end - 1
    from[0] = end
    for (let at = 1; at <= quote.length; at += 1) {
      const above = cost[at]!
      const aboveFrom = from[at]!
      let least = diagonal + (quote.charCodeAt(at - 1) === letter ? 0 : 1)
      let leastFrom = diagonalFrom
      if (above + 1 < least) {
        least = above + 1
        leastFrom = aboveFrom
      }
      if (cost[at - 1]! + 1 < least) {
        least = cost[at - 1]! + 1
        leastFrom = from[at - 1]!
      }
      cost[at] = least
      from[at] = leastFrom
      diagonal = above
      diagonalFrom = aboveFrom
    }
    edits[end] = cost[quote.length]!
    starts[end] = from[quote.length]!
  }
  return { edits, starts }
}

function alikeIn(text: string, quote: string): Passage[] {
  const { edits, starts } = closestEndings(text, quote)
  const found: Passage[] = []
  const tried: Passage[] = []
  const isTried = (start: number, end: number): boolean =>
    tried.some((one) => Math.min(one.end, end) - Math.max(one.start, start) > quote.length / 3)
  while (found.length < 2 && tried.length < MOST_TRIES) {
    let best: (Passage & { edits: number; off: number }) | undefined
    for (let end = 1; end <= text.length; end += 1) {
      const start = starts[end]!
      const off = Math.abs(end - start - quote.length)
      const count = edits[end]!
      if (
        count <= quote.length / 2 &&
        (!best || count < best.edits || (count === best.edits && off < best.off)) &&
        !isTried(start, end)
      ) {
        best = { start, end, edits: count, off }
      }
    }
    if (!best) {
      break
    }
    const { start, end } = best
    tried.push({ start, end })
    if (measureTextSimilarity(quote, text.slice(start, end)) >= ALIKE) {
      found.push({ start, end })
    }
  }
  return found
}

/** Blocks that follow each other are read as one text: a comment may be on several. */
function stretches(text: string, blocks: readonly PassageBlock[]): PassageBlock[] {
  const joined: PassageBlock[] = []
  for (const { start, end, isTable } of blocks) {
    const last = joined.at(-1)
    if (last && !last.isTable && !isTable && !text.slice(last.end, start).trim()) {
      last.end = end
    } else {
      joined.push({ start, end, isTable })
    }
  }
  return joined
}

/**
 * Where `blocks` still say what a comment quotes, word for word or with small edits; at most two,
 * as with two nobody can tell. Rows of a table have to be the same: those that differ in a few
 * letters are different rows.
 */
export function editedPassages(
  text: string,
  blocks: readonly PassageBlock[],
  quote: string,
  isWholeBlock: boolean
): Passage[] {
  if (quote.length < SHORTEST) {
    return []
  }
  const parts = stretches(text, blocks)
  const same: Passage[] = []
  for (const { start, end } of parts) {
    let at = text.indexOf(quote, start)
    while (at !== -1 && at + quote.length <= end && same.length < 2) {
      same.push({ start: at, end: at + quote.length })
      at = text.indexOf(quote, at + 1)
    }
  }
  // The words went somewhere else: what is like them here is not them.
  if (same.length > 0 || text.includes(quote)) {
    return same
  }
  const looked = toLengthPreservingLowerCase(quote)
  const length = parts.reduce((sum, { start, end }) => sum + end - start, 0)
  if (length * quote.length > MOST_STEPS) {
    return []
  }
  const alike: Passage[] = []
  for (const { start, end, isTable } of parts) {
    const part = toLengthPreservingLowerCase(text.slice(start, end))
    if (!isTable) {
      alike.push(
        ...alikeIn(part, looked).map((one) => ({ start: start + one.start, end: start + one.end }))
      )
    } else if (isWholeBlock && measureTextSimilarity(looked, part) >= ALIKE) {
      alike.push({ start, end })
    }
    if (alike.length > 1) {
      break
    }
  }
  return alike.slice(0, 2)
}
