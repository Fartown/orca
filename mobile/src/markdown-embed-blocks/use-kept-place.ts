import { useCallback, useEffect, useRef } from 'react'
import type { HostInstance } from 'react-native'

/** Each run of words, as a document shows it and as its editor does. */
const RUNS = '[dir="auto"], p, h1, h2, h3, h4, h5, h6, td, th, pre'
/** Until then the pictures and pages around the place are still being drawn, and would push it away. */
const DRAWN_MS = 2000

/** What is seen comes first, from the top down, and then what is nearest to it. */
type Place = { words: string; top: number }[]

const scrollerIn = (frame: HTMLElement): Element | undefined =>
  Array.from(frame.querySelectorAll('*')).find(
    (each) =>
      each.scrollHeight > each.clientHeight && /auto|scroll/.test(getComputedStyle(each).overflowY)
  )

/** Only the words that are there once: the others do not tell where they are. */
function runsIn(scroller: Element): Map<string, Element> {
  const runs = new Map<string, Element>()
  const repeated = new Set<string>()
  for (const run of scroller.querySelectorAll(RUNS)) {
    const words = run.textContent.replace(/\s+/g, ' ').trim()
    if (runs.has(words)) {
      repeated.add(words)
    }
    runs.set(words, run)
  }
  repeated.forEach((words) => runs.delete(words))
  return runs
}

const topIn = (scroller: Element, run: Element): number =>
  run.getBoundingClientRect().top - scroller.getBoundingClientRect().top

function placeIn(frame: HTMLElement): Place {
  const scroller = scrollerIn(frame)
  if (!scroller || scroller.scrollTop === 0) {
    return []
  }
  const reach = ({ top }: { top: number }): number => (top < 0 ? scroller.clientHeight - top : top)
  return Array.from(runsIn(scroller), ([words, run]) => ({
    words,
    top: topIn(scroller, run)
  })).sort((a, b) => reach(a) - reach(b))
}

function showPlace(frame: HTMLElement, place: Place): (() => void) | undefined {
  const scroller = place.length > 0 && scrollerIn(frame)
  if (!scroller) {
    return undefined
  }
  const runs = runsIn(scroller)
  const found = place.find(({ words }) => runs.has(words))
  const run = found && runs.get(found.words)
  if (!run) {
    return undefined
  }
  const top = Math.min(Math.max(found.top, 0), scroller.clientHeight)
  const resizes = new ResizeObserver(() => {
    if (run.isConnected) {
      scroller.scrollTop += topIn(scroller, run) - top
    }
  })
  // Told of each once before the next frame is drawn, and then whenever its height changes.
  Array.from(scroller.children, (child) => resizes.observe(child))
  const letGo = (): void => resizes.disconnect()
  scroller.addEventListener('pointerdown', letGo, { once: true })
  scroller.addEventListener('wheel', letGo, { once: true, passive: true })
  setTimeout(letGo, DRAWN_MS)
  return letGo
}

/** For the ref of what a document is in: shown another way, it is where the reader was. */
export function useKeptPlace(
  documentId: string,
  isReading: boolean
): (host: HostInstance | null) => void {
  const frameRef = useRef<HTMLElement | null>(null)
  const keptRef = useRef<{ documentId: string; place: Place } | null>(null)
  useEffect(() => {
    const kept = keptRef.current
    return frameRef.current && kept?.documentId === documentId
      ? showPlace(frameRef.current, kept.place)
      : undefined
  }, [documentId, isReading])
  return useCallback(
    (host) => {
      if (host instanceof HTMLElement) {
        frameRef.current = host
      } else if (frameRef.current) {
        // It is still on the page when its ref is taken back.
        keptRef.current = { documentId, place: placeIn(frameRef.current) }
        frameRef.current = null
      }
    },
    [documentId]
  )
}
