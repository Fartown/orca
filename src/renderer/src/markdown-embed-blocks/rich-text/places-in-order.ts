import { NEW, placesBefore, type DocumentBlock } from '../block-keys'

/** The most of `places` that can stay when the others are taken out for all to be in order. */
function longestRise(places: readonly number[]): Set<number> {
  /** For every length the rise that ends lowest. */
  const rises: number[][] = []
  for (const place of places) {
    const longer = rises.findLastIndex((rise) => (rise.at(-1) ?? NEW) < place) + 1
    rises[longer] = [...(rises[longer - 1] ?? []), place]
  }
  return new Set(rises.at(-1))
}

/**
 * `placesBefore` for where blocks cannot trade places, so that one of them has to be `NEW`: a plain
 * one if possible.
 */
export function placesInOrder(
  before: readonly DocumentBlock[],
  after: readonly DocumentBlock[]
): number[] {
  const from = placesBefore(before, after)
  const staying = longestRise(from.filter((was, at) => was !== NEW && after[at].isLive))
  let nextLive = before.length
  for (let at = after.length - 1; at >= 0; at -= 1) {
    if (after[at].isLive ? !staying.has(from[at]) : from[at] > nextLive) {
      from[at] = NEW
    } else if (after[at].isLive) {
      nextLive = from[at]
    }
  }
  let last = NEW
  return from.map((was) => {
    if (was <= last) {
      return NEW
    }
    last = was
    return was
  })
}
