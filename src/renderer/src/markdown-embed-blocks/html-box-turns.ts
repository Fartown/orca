import { hasRoomFor, isAnyStarting, watchRuns } from './html-box-runs'
import { isRushedPast, watchReader } from './reader-rush'
import { distanceFromWindow } from './window-distance'

/** How long a block takes at most to start its page once it is told to. */
const TAKEN_UP_MS = 100

/** A block whose page is not running yet. */
type Turn = { slot: Element; start: () => void }

const turns = new Set<Turn>()
let givenAt = -TAKEN_UP_MS

/**
 * Pages the reader can see start at once. Those they are getting to come one after another, and only
 * where that costs none that is nearer: they are to be drawn before they are reached.
 */
function giveTurns(): void {
  const next = Array.from(turns, (turn) => ({ turn, away: distanceFromWindow(turn.slot) }))
  for (const { turn, away } of next.toSorted((one, other) => one.away - other.away)) {
    if (isRushedPast(turn.slot)) {
      continue
    }
    const busy = performance.now() - givenAt < TAKEN_UP_MS || isAnyStarting()
    if (away > 0 && (busy || !hasRoomFor(away))) {
      return
    }
    givenAt = performance.now()
    turns.delete(turn)
    turn.start()
  }
}

watchReader(giveTurns)
watchRuns(giveTurns)

/** Calls `start` when it is time for the page in `slot`; the result gives the turn up. */
export function takeTurn(slot: Element, start: () => void): () => void {
  const turn = { slot, start }
  turns.add(turn)
  giveTurns()
  return () => turns.delete(turn)
}
