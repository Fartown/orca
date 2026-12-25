const GIGABYTES: unknown = 'deviceMemory' in navigator ? navigator.deviceMemory : null

/** Pages that run at once. An iPhone does not say how much memory it has, and has 4 GB or more. */
export const LIVE_PAGES =
  typeof GIGABYTES !== 'number' ? 3 : GIGABYTES >= 8 ? 4 : GIGABYTES >= 4 ? 3 : 2

type LivePage = {
  /** Null while the reader can see it or nearly so. */
  distance: () => number | null
  /** The reader did something in it, which stopping it would undo. */
  isTouched: () => boolean
  stop: () => void
}

const live = new Set<LivePage>()

/** While there are too many, stops the farthest of those the reader has left alone, but not `newest`. */
export function stopFarPages(newest?: LivePage): void {
  const isLeft = (touched: boolean): LivePage | undefined =>
    Array.from(live)
      .filter((each) => each !== newest && each.distance() !== null && each.isTouched() === touched)
      .sort((one, other) => (other.distance() ?? 0) - (one.distance() ?? 0))[0]
  while (live.size > LIVE_PAGES) {
    // What the reader did in a page is worth keeping, up to what the phone's memory can take.
    const least = isLeft(false) ?? (live.size > LIVE_PAGES * 2 ? isLeft(true) : undefined)
    if (!least) {
      break
    }
    live.delete(least)
    least.stop()
  }
}

/** Counts a page in for as long as it runs. */
export function joinLivePages(page: LivePage): () => void {
  live.add(page)
  stopFarPages(page)
  return () => {
    live.delete(page)
  }
}
