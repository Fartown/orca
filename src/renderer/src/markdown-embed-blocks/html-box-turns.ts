import { hasRoomFor, isAnyStarting, startingRuns, watchRuns } from './html-box-runs'
import { isRushedPast, watchReader } from './reader-rush'
import { isPrinting, watchPrinting } from '@/markdown-embed-blocks/use-printing'
import { distanceFromWindow } from './window-distance'

/** How long a block takes at most to start its page once it is told to. */
const TAKEN_UP_MS = 100
/** While one is starting, the others are looked at again this often. */
const LOOK_AGAIN_MS = 200
/** For paper all of them are started, this many at once. */
const AT_ONCE_FOR_PAPER = 4

/** A block whose page is not running yet. */
type Turn = { slot: Element; start: () => void }

const turns = new Set<Turn>()
let givenAt = -TAKEN_UP_MS
let looking = 0
/** A page also comes into sight without a scroll: the window grows, or what is above it shrinks. */
const sight = new IntersectionObserver(
  (entries) => entries.some(({ isIntersecting }) => isIntersecting) && giveTurns()
)

function dropTurn(turn: Turn): void {
  turns.delete(turn)
  sight.unobserve(turn.slot)
}

/**
 * Pages the reader can see start at once. Those they are getting to come one after another, and only
 * where that costs none that is nearer: they are to be drawn before they are reached.
 */
function giveTurns(): void {
  window.clearTimeout(looking)
  const next = Array.from(turns, (turn) => ({ turn, away: distanceFromWindow(turn.slot) }))
  for (const { turn, away } of next.toSorted((one, other) => one.away - other.away)) {
    if (isPrinting()) {
      if (startingRuns() >= AT_ONCE_FOR_PAPER) {
        looking = window.setTimeout(giveTurns, LOOK_AGAIN_MS)
        return
      }
      dropTurn(turn)
      turn.start()
      continue
    }
    if (isRushedPast(turn.slot)) {
      continue
    }
    const busy = performance.now() - givenAt < TAKEN_UP_MS || isAnyStarting()
    if (away > 0 && busy) {
      looking = window.setTimeout(giveTurns, LOOK_AGAIN_MS)
      return
    }
    if (away > 0 && !hasRoomFor(away)) {
      return
    }
    givenAt = performance.now()
    dropTurn(turn)
    turn.start()
  }
}

watchReader(giveTurns)
watchRuns(giveTurns)
watchPrinting(giveTurns)

/** Calls `start` when it is time for the page in `slot`; the result gives the turn up. */
export function takeTurn(slot: Element, start: () => void): () => void {
  const turn = { slot, start }
  turns.add(turn)
  sight.observe(slot)
  giveTurns()
  return () => dropTurn(turn)
}
