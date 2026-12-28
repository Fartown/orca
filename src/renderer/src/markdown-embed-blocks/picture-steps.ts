import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { flushSync } from 'react-dom'

/** Gets a picture ready, and gives what shows it over the window at once; null when it cannot be shown. */
type Opener = () => Promise<(() => void) | null>

/** What of a document is looked at over the whole window. */
const openers = new WeakMap<Element, Opener>()
const STOPS = 'img, [data-board-block]'
const DOCUMENT = '.markdown-body, .ProseMirror'
/** A linked picture opens its link, and one that is missing has nothing to show. */
const PASSED = 'a *, [data-picture-missing]'
/** Lower than this it is a badge or an icon in a line of text. */
const LEAST_HEIGHT = 40

function isIcon(stop: Element): boolean {
  // One that has not come yet has no height either.
  return (
    stop instanceof HTMLImageElement && stop.naturalWidth > 0 && stop.offsetHeight < LEAST_HEIGHT
  )
}

const POLL_MS = 50
const WAIT_MS = 10_000
/** Longer than this, and the reader is told that it is on its way. */
const SLOW_MS = 200

export async function until(isDone: () => boolean): Promise<void> {
  const end = performance.now() + WAIT_MS
  while (!isDone() && performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

/** Makes `ref` one of the pictures that a reader can step to. */
export function usePictureStop(ref: RefObject<Element | null>, opener: Opener): void {
  const open = useEffectEvent(opener)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) {
      return
    }
    openers.set(element, () => open())
    return () => void openers.delete(element)
  })
}

/** The pictures of a document. A board is given these: on a shared page its code is loaded apart, and has none itself. */
export const pictureStops = {
  around: (current: Element): Element[] =>
    Array.from(current.closest(DOCUMENT)?.querySelectorAll(STOPS) ?? []).filter(
      (stop) =>
        openers.has(stop) &&
        !stop.matches(PASSED) &&
        stop.checkVisibility() &&
        (stop === current || !isIcon(stop))
    ),
  prepare: async (stop: Element): Promise<(() => void) | null> => {
    try {
      return (await openers.get(stop)?.()) ?? null
    } catch {
      return null
    }
  }
}

export type StepDirection = -1 | 1
export type PictureSteps = {
  /** Which one it is, and of how many; null in a document so long that only a part of it is drawn. */
  place: string | null
  canGo: (by: StepDirection) => boolean
  go: (by: StepDirection) => void
  /** The way it goes, once that takes a while. */
  slow: StepDirection | null
  /** What was asked for is not to come any more. */
  stop: () => void
}

/**
 * From the picture that fills the window to those before and after it in the document. `leave` puts
 * this one away without a move. Null while nothing is open, and for a picture that is the only one.
 */
export function usePictureSteps(
  { around, prepare }: typeof pictureStops,
  current: Element | null,
  leave: () => void
): PictureSteps | null {
  /** Those that turned out to have nothing to show: they are not counted any more. */
  const [passed, setPassed] = useState<readonly Element[]>([])
  const stops = useMemo(
    () => (current ? around(current).filter((stop) => !passed.includes(stop)) : []),
    [around, current, passed]
  )
  const [wanted, setWanted] = useState<Element | null>(null)
  const [slow, setSlow] = useState<StepDirection | null>(null)
  const going = useRef<Element | null>(null)
  const stop = (): void => {
    going.current = null
    setWanted(null)
    setSlow(null)
  }
  const onAway = useEffectEvent(stop)
  useEffect(() => () => onAway(), [current])

  const at = current ? stops.indexOf(current) : -1
  if (!current || at === -1 || stops.length < 2) {
    return null
  }

  const go = async (by: StepDirection): Promise<void> => {
    // A second press while the first is on its way goes on from there.
    let next = stops.indexOf(going.current ?? current) + by
    const empty: Element[] = []
    for (; stops[next]; next += by) {
      const picture = stops[next]!
      // Back again before the other one came.
      if (picture === current) {
        break
      }
      going.current = picture
      setWanted(picture)
      const timer = setTimeout(() => setSlow(by), SLOW_MS)
      const show = await prepare(picture)
      clearTimeout(timer)
      if (going.current !== picture) {
        return
      }
      if (show && !isIcon(picture)) {
        // Behind the window, so that it closes to where this one is.
        void picture.scrollIntoView({ block: 'center', behavior: 'instant' })
        // At once, or a key that is pressed between the two would go to the text.
        flushSync(() => {
          show()
          leave()
        })
        break
      }
      empty.push(picture)
    }
    stop()
    setPassed((before) => [...before, ...empty])
  }
  const ahead = wanted ? stops.indexOf(wanted) : at
  return {
    place: current.closest('[data-index]') ? null : `${at + 1} / ${stops.length}`,
    canGo: (by) => stops[ahead + by] !== undefined,
    go: (by) => void go(by),
    slow,
    stop
  }
}
