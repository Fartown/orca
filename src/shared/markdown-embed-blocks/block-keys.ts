/** One block of a document: `kind` says what it is and `text` what is in it. */
export type DocumentBlock = {
  kind: string
  text: string
  /** There is something in it that the reader uses, e.g. a page that runs. */
  isLive: boolean
  /** The source of that, by which a list item or a callout is known after its words have changed. */
  live?: string
}

export type KeyedBlock = DocumentBlock & { key: string }

/** The place of a block that was not there. */
export const NEW = -1

function push<Key>(places: Map<Key, number[]>, key: Key, place: number): void {
  const known = places.get(key)
  if (known) {
    known.push(place)
  } else {
    places.set(key, [place])
  }
}

/** For each block of `after` the place it had in `before`, or `NEW`. */
export function placesBefore(
  before: readonly DocumentBlock[],
  after: readonly DocumentBlock[]
): number[] {
  const from = after.map(() => NEW)
  const taken = new Set<number>()
  const isSame = (at: number, was: number): boolean =>
    was in before &&
    at in after &&
    before[was].text === after[at].text &&
    before[was].kind === after[at].kind
  const take = (at: number, was: number): void => {
    from[at] = was
    taken.add(was)
  }
  const pair = (at: number, was: number): boolean => {
    if (from[at] !== NEW || taken.has(was) || !isSame(at, was)) {
      return false
    }
    take(at, was)
    return true
  }
  /** Pairs the neighbours of a pair, on one side, for as long as they are the same. */
  const spread = (at: number, was: number, step: 1 | -1): void => {
    let next = step
    while (pair(at + next, was + next)) {
      next += step
    }
  }
  const openPlaces = (
    blocks: readonly DocumentBlock[],
    isOpen: (place: number) => boolean,
    by: 'text' | 'live' = 'text'
  ): Map<string, number[]> => {
    const places = new Map<string, number[]>()
    blocks.forEach(({ kind, [by]: written }, place) => {
      if (written !== undefined && isOpen(place)) {
        push(places, `${kind}\n${written}`, place)
      }
    })
    return places
  }

  const countSame = (at: number, was: number, step: 1 | -1): number => {
    let count = 0
    while (isSame(at + count * step, was + count * step)) {
      count += 1
    }
    return count
  }
  const last = [after.length - 1, before.length - 1] as const
  // The first of two that are the same may be the one that is gone: more of the same tells which.
  const isEndSurer = countSame(0, 0, 1) < countSame(...last, -1)
  if (isEndSurer) {
    spread(after.length, before.length, -1)
  }
  spread(-1, -1, 1)
  spread(after.length, before.length, -1)
  const were = openPlaces(before, (place) => !taken.has(place))
  const are = openPlaces(after, (place) => from[place] === NEW)
  // A text there is only one of tells where the ones around it belong, e.g. rules between sections.
  for (const [text, [at, ...others]] of are) {
    const [was, ...othersBefore] = were.get(text) ?? []
    if (was !== undefined && others.length + othersBefore.length === 0 && pair(at, was)) {
      spread(at, was, 1)
      spread(at, was, -1)
    }
  }
  for (const [text, places] of are) {
    const left = (were.get(text) ?? []).filter((was) => !taken.has(was))
    places.filter((at) => from[at] === NEW).forEach((at, nth) => pair(at, left[nth] ?? NEW))
  }
  const liveBefore = openPlaces(before, (place) => !taken.has(place), 'live')
  for (const [live, places] of openPlaces(after, (place) => from[place] === NEW, 'live')) {
    liveBefore
      .get(live)
      ?.slice(0, places.length)
      .forEach((was, nth) => take(places[nth], was))
  }

  // What is left between two that stayed was written anew in its place.
  const rewritten = new Map<string, number[]>()
  let gap = 0
  before.forEach(({ kind }, was) => {
    if (taken.has(was)) {
      gap = was + 1
    } else {
      push(rewritten, `${gap} ${kind}`, was)
    }
  })
  gap = 0
  after.forEach(({ kind }, at) => {
    if (from[at] === NEW) {
      from[at] = rewritten.get(`${gap} ${kind}`)?.shift() ?? NEW
    } else {
      gap = from[at] + 1
    }
  })
  return from
}

/**
 * The keys of a document's blocks after it was edited: a block that is still there keeps its own,
 * wherever it is now, and one that was rewritten takes over that of the block it replaces.
 */
export function keepBlockKeys(
  before: readonly KeyedBlock[],
  after: readonly DocumentBlock[],
  newKey: () => string
): string[] {
  const from = placesBefore(before, after)
  // Blocks that trade places are taken out and put in again: let that be a plain one, drawn anew.
  let firstLive = before.length
  for (let at = after.length - 1; at >= 0; at -= 1) {
    if (after[at].isLive && from[at] !== NEW) {
      firstLive = Math.min(firstLive, from[at])
    } else if (from[at] > firstLive) {
      from[at] = NEW
    }
  }
  return from.map((was) => (was === NEW ? newKey() : before[was].key))
}
