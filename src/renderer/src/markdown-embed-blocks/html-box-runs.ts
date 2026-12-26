import type { HtmlBoxSurface } from '../../../shared/markdown-embed-blocks/html-box-document'
import type { NativeChatVisualTheme } from '../../../shared/native-chat/visuals/native-chat-visual-theme'
import type { EmbedDocument } from './embed-surface'
import { startHtmlBoxRun, type HtmlBoxHolder, type HtmlBoxRun } from './html-box-run'
import { placeOfPage } from './page-blocks'
import { holdPageGrounds } from './page-ground'
import { isPrinting, watchPrinting } from '@/markdown-embed-blocks/use-printing'
import { distanceFromWindow } from './window-distance'

/** Pages kept going at once; past it the one farthest from the reader starts over when it is needed. */
const LIVE_LIMIT = 5
/** No page this close to the window is given up for another. */
const KEPT_WITHIN_PX = 1_000
/** Nor one that is hardly any farther: the reader may turn back. */
const WORTH_PX = 500
/** One that has not said a word for this long is not waited for. */
const STARTS_WITHIN_MS = 4_000
/** Farther than any part of a document. */
const OUT_OF_DOCUMENT = Number.MAX_SAFE_INTEGER

type Place = {
  /** The document the page is part of; null where a page has nothing to come back to. */
  document: EmbedDocument | null
  slot: HTMLElement
  /** Another page is there until this one has all of itself to show. */
  isTaken?: boolean
}

/** A page no block shows, until one does again or its document is closed. */
type Wait = { bench: HTMLElement; place: string; end: () => void }

/** Whether a frame can change its place without its page starting over; Safari cannot do it yet. */
const canMovePages = (): boolean => 'moveBefore' in Element.prototype

/** Every page that is running, the one looked at longest ago first. */
const live = new Map<
  HtmlBoxRun,
  { document: EmbedDocument | null; wait: Wait | null; startedAt: number }
>()
const listeners = new Set<() => void>()
let sideline: HTMLElement | null = null

const tell = (): void => Array.from(listeners).forEach((listener) => listener())

/** Calls `listener` whenever a page has started, has changed or is gone. */
export function watchRuns(listener: () => void): void {
  listeners.add(listener)
}

/** Out of sight but as large as it was, so a page waiting here is not laid out again. */
function benchFor(frame: HTMLIFrameElement): HTMLElement {
  if (!sideline) {
    sideline = document.createElement('div')
    sideline.inert = true
    sideline.style.cssText = 'position:fixed;top:0;left:-30000px;visibility:hidden'
    document.body.append(sideline)
  }
  const bench = document.createElement('div')
  bench.style.cssText = `position:relative;width:${frame.clientWidth}px;height:${frame.clientHeight}px`
  sideline.append(bench)
  return bench
}

function drop(run: HtmlBoxRun): void {
  const { holder } = run
  live.get(run)?.wait?.end()
  live.delete(run)
  run.holder = null
  run.close()
  holder?.onDropped()
  tell()
}

/** The pages that can be given up, the farthest first and of those in no document the oldest. */
function spareRuns(): { run: HtmlBoxRun; away: number }[] {
  const runs = Array.from(live, ([run, { wait }]) => ({
    run,
    away: wait ? OUT_OF_DOCUMENT : distanceFromWindow(run.frame)
  }))
  // What the reader did in a page is not ours to lose, and one they can see has to stay.
  return runs
    .filter(
      ({ run, away }) =>
        away > KEPT_WITHIN_PX &&
        (!run.touched || run.state().phase === 'left') &&
        (away === OUT_OF_DOCUMENT || !isStarting(run))
    )
    .toSorted((one, other) => other.away - one.away)
}

function isStarting(run: HtmlBoxRun): boolean {
  const startedAt = live.get(run)?.startedAt ?? 0
  return run.state().phase === 'loading' && performance.now() - startedAt < STARTS_WITHIN_MS
}

export const startingRuns = (): number => Array.from(live.keys()).filter(isStarting).length
export const isAnyStarting = (): boolean => startingRuns() > 0

/** Whether a page this far from the reader can start without costing one that is nearer. */
export const hasRoomFor = (away: number): boolean =>
  live.size < LIVE_LIMIT || (spareRuns()[0]?.away ?? 0) > away + WORTH_PX

function makeRoom(): void {
  if (isPrinting()) {
    return
  }
  for (const { run } of spareRuns()) {
    if (live.size < LIVE_LIMIT) {
      return
    }
    drop(run)
  }
}

// What ran for paper alone is given up again.
watchPrinting(makeRoom)

/** The page of `source`, shown in `slot`: the one waiting for this document, or a new run of it. */
export function showHtmlBox(
  source: string,
  place: Place,
  theme: NativeChatVisualTheme,
  surface: HtmlBoxSurface,
  holder: HtmlBoxHolder
): HtmlBoxRun {
  const { slot } = place
  for (const [run, entry] of live) {
    if (
      entry.wait &&
      entry.document?.key === place.document?.key &&
      run.source === source &&
      entry.wait.place === placeOfPage(slot, source)
    ) {
      holdPageGrounds(run.frame)
      slot.moveBefore(run.frame, null)
      entry.wait.end()
      entry.wait = null
      run.holder = holder
      run.wear(theme)
      seeHtmlBox(run)
      return run
    }
  }
  makeRoom()
  const run = startHtmlBoxRun(source, theme, surface, place.isTaken)
  run.holder = holder
  live.set(run, { document: place.document, wait: null, startedAt: performance.now() })
  run.subscribe(tell)
  slot.append(run.frame)
  return run
}

/** The page that runs in `block`, if any does; of two, the one the reader sees. */
export function htmlBoxIn(block: Element): HtmlBoxRun | null {
  const runs = Array.from(live.keys()).filter((run) => block.contains(run.frame))
  return runs.find((run) => run.state().phase !== 'loading') ?? runs[0] ?? null
}

/** The page whose frame `element` is. */
export const htmlBoxOf = (element: Element | null): HtmlBoxRun | null =>
  Array.from(live.keys()).find(({ frame }) => frame === element) ?? null

/** Marks a page as the one looked at last. */
export function seeHtmlBox(run: HtmlBoxRun): void {
  const entry = live.get(run)
  if (entry) {
    live.delete(run)
    live.set(run, entry)
  }
}

/**
 * The block that shows a page goes away: the page waits for it, or ends where it cannot. Not when
 * the block, which goes by its `holder`, has lost the page to another one.
 */
export function leaveHtmlBox(run: HtmlBoxRun, holder = run.holder): void {
  const entry = live.get(run)
  if (!entry || entry.wait || run.holder !== holder) {
    return
  }
  run.holder = null
  const { document: owner } = entry
  const { frame } = run
  const canWait = canMovePages() && frame.isConnected && frame.ownerDocument === document
  const place = placeOfPage(frame, run.source)
  if (!owner?.isOpen() || !canWait || place === null || run.state().phase === 'left') {
    drop(run)
    return
  }
  const bench = benchFor(frame)
  // A page out of sight must not go on taking what is typed.
  if (document.activeElement === frame) {
    frame.blur()
  }
  run.fill(false)
  bench.moveBefore(frame, null)
  run.rest(true)
  const stopWatching = owner.subscribe(() => {
    if (!owner.isOpen()) {
      drop(run)
    }
  })
  entry.wait = {
    bench,
    place,
    end: () => {
      stopWatching()
      bench.remove()
    }
  }
}

export function closeHtmlBox(run: HtmlBoxRun): void {
  if (live.has(run)) {
    run.holder = null
    drop(run)
  }
}
