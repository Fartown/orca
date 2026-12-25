/**
 * While a page is partly above the window, every step of a scroll waits for that page to draw itself
 * again, and so it does when a page changes its size. A page that is starting keeps it, and in a
 * browser all the others too, from doing so in time. Hence nothing starts or grows on the way.
 */

/** Pixels a millisecond: a reader who scrolls faster than this is on their way and reads nothing. */
const RUSH_SPEED = 2
/** They have arrived when they slow down, or when nothing has scrolled for this long. */
const ARRIVED_AFTER_MS = 200
/** Speed is taken over this long, so that one late frame does not pass for slowing down. */
const MEASURED_OVER_MS = 80
/** Between two flicks the reader pauses for longer than this, which says nothing of their speed. */
const PAUSE_MS = 50

/** Where a scroller was when its speed was last taken, and when it last moved. */
type Motion = { top: number; at: number; movedAt: number; rushing: boolean; stopping: number }

const motions = new Map<Element, Motion>()
const listeners = new Set<() => void>()

const tell = (): void => Array.from(listeners).forEach((listener) => listener())

function stop(scroller: Element): void {
  motions.delete(scroller)
  tell()
}

function onScroll({ target, timeStamp: now }: Event): void {
  const scroller = target instanceof Document ? target.scrollingElement : target
  if (!(scroller instanceof Element)) {
    return
  }
  const top = scroller.scrollTop
  const motion = motions.get(scroller) ?? {
    top,
    at: now,
    movedAt: now,
    rushing: false,
    stopping: 0
  }
  motions.set(scroller, motion)
  window.clearTimeout(motion.stopping)
  motion.stopping = window.setTimeout(stop, ARRIVED_AFTER_MS, scroller)
  if (now - motion.movedAt > PAUSE_MS) {
    motion.top = top
    motion.at = now
  }
  motion.movedAt = now
  const took = now - motion.at
  if (took < MEASURED_OVER_MS) {
    return
  }
  motion.rushing = Math.abs(top - motion.top) > RUSH_SPEED * took
  motion.top = top
  motion.at = now
  tell()
}

window.addEventListener('scroll', onScroll, { capture: true, passive: true })

/** Whether the reader is scrolling the part of the app `element` is in. */
export const isScrolledPast = (element: Element): boolean =>
  Array.from(motions.keys()).some((scroller) => scroller.contains(element))

export const isRushedPast = (element: Element): boolean =>
  Array.from(motions).some(([scroller, { rushing }]) => rushing && scroller.contains(element))

/** Calls `listener` now and then while the reader scrolls, and once they have stopped. */
export function watchReader(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Runs `run` now, or once the reader has moved on so that `may` holds; the result calls that off. */
export function onceReaderLets(may: () => boolean, run: () => void): () => void {
  const attempt = (): void => {
    if (may()) {
      listeners.delete(attempt)
      run()
    }
  }
  const stopWatching = watchReader(attempt)
  attempt()
  return stopWatching
}
