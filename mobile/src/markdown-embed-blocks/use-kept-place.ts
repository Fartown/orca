import { useCallback, useEffect, useRef, type Ref, type RefObject } from 'react'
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

type ShownPlace = {
  letGo: () => void
  /** The reader has not gone anywhere since. */
  isStill: () => boolean
}

function showPlace(frame: HTMLElement, place: Place): ShownPlace {
  const scroller = scrollerIn(frame)
  const runs = scroller && runsIn(scroller)
  const found = runs && place.find(({ words }) => runs.has(words))
  const run = found && runs.get(found.words)
  const top = scroller && found ? Math.min(Math.max(found.top, 0), scroller.clientHeight) : 0
  let at = 0
  const resizes = new ResizeObserver(() => {
    if (scroller && run?.isConnected) {
      scroller.scrollTop += topIn(scroller, run) - top
      at = scroller.scrollTop
    }
  })
  const letGo = (): void => resizes.disconnect()
  if (scroller && run) {
    // Told of each once before the next frame is drawn, and then whenever its height changes.
    Array.from(scroller.children, (child) => resizes.observe(child))
    scroller.addEventListener('pointerdown', letGo, { once: true })
    scroller.addEventListener('wheel', letGo, { once: true, passive: true })
    setTimeout(letGo, DRAWN_MS)
  } else if (scroller && place.length === 0) {
    scroller.scrollTop = 0
  }
  return { letGo, isStill: () => Math.abs((scrollerIn(frame)?.scrollTop ?? 0) - at) < 2 }
}

/** How a document is looked at; null while another tab is. */
export type DocumentView = 'reading' | 'editing' | null

/**
 * For the refs of what a document is read in and edited in: shown the other way, it is where the
 * reader was. The first stays on the page meanwhile, and stays put when they went nowhere else.
 */
export function useKeptPlace(view: DocumentView): {
  readingRef: RefObject<HTMLDivElement | null>
  editorRef: Ref<HostInstance>
} {
  const readingRef = useRef<HTMLDivElement>(null)
  const editorHostRef = useRef<HTMLElement | null>(null)
  const lastViewRef = useRef<DocumentView>(null)
  const placeRef = useRef<{ place: Place; hasMoved: boolean }>({ place: [], hasMoved: false })
  const shownRef = useRef<ShownPlace | null>(null)
  useEffect(() => {
    const { current: reading } = readingRef
    const { current: editor } = editorHostRef
    const { current: last } = lastViewRef
    lastViewRef.current = view ?? last
    if (view === 'editing' && editor) {
      if (last === 'reading' && reading) {
        placeRef.current = { place: placeIn(reading), hasMoved: false }
      }
      shownRef.current = showPlace(editor, placeRef.current.place)
      return shownRef.current.letGo
    }
    if (view === 'reading' && reading && last === 'editing' && placeRef.current.hasMoved) {
      return showPlace(reading, placeRef.current.place).letGo
    }
    return undefined
  }, [view])
  const editorRef = useCallback((host: HostInstance | null) => {
    if (host instanceof HTMLElement) {
      editorHostRef.current = host
      return
    }
    // It is still on the page when its ref is taken back.
    if (editorHostRef.current && shownRef.current?.isStill() === false) {
      placeRef.current = { place: placeIn(editorHostRef.current), hasMoved: true }
    }
    editorHostRef.current = null
  }, [])
  return { readingRef, editorRef }
}
