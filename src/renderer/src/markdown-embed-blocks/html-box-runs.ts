import type { HtmlBoxSurface } from '../../../shared/markdown-embed-blocks/html-box-document'
import type { NativeChatVisualTheme } from '../../../shared/native-chat/visuals/native-chat-visual-theme'
import { startHtmlBoxRun, type HtmlBoxHolder, type HtmlBoxRun } from './html-box-run'

/** Pages kept going at once; past it the one looked at longest ago starts over when it is needed. */
const LIVE_LIMIT = 8

type Place = {
  /** The document the page is part of; null where a page has nothing to come back to. */
  document: string | null
  slot: HTMLElement
}

/** Whether a frame can change its place without its page starting over; Safari cannot do it yet. */
const canMovePages = (): boolean => 'moveBefore' in Element.prototype

/** Every page that is running, the one looked at longest ago first. */
const live = new Map<HtmlBoxRun, { document: string | null; bench: HTMLElement | null }>()
let sideline: HTMLElement | null = null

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
  live.get(run)?.bench?.remove()
  live.delete(run)
  run.holder = null
  run.close()
  holder?.onDropped()
}

function makeRoom(): void {
  for (const run of live.keys()) {
    if (live.size < LIVE_LIMIT) {
      return
    }
    // What the reader did in a page is not ours to lose, and one they can see has to stay.
    if (run.resting && !run.touched) {
      drop(run)
    }
  }
}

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
    if (entry.bench && entry.document === place.document && run.source === source) {
      slot.moveBefore(run.frame, null)
      entry.bench.remove()
      entry.bench = null
      run.holder = holder
      run.wear(theme)
      seeHtmlBox(run)
      return run
    }
  }
  makeRoom()
  const run = startHtmlBoxRun(source, theme, surface)
  run.holder = holder
  live.set(run, { document: place.document, bench: null })
  slot.append(run.frame)
  return run
}

/** Marks a page as the one looked at last. */
export function seeHtmlBox(run: HtmlBoxRun): void {
  const entry = live.get(run)
  if (entry) {
    live.delete(run)
    live.set(run, entry)
  }
}

/** The block that shows a page goes away: the page waits for it, or ends where it cannot. */
export function leaveHtmlBox(run: HtmlBoxRun): void {
  const entry = live.get(run)
  if (!entry || entry.bench) {
    return
  }
  run.holder = null
  const { frame } = run
  const canWait = canMovePages() && frame.isConnected && frame.ownerDocument === document
  if (entry.document === null || !canWait || run.state().phase === 'left') {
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
  entry.bench = bench
  run.rest(true)
}

export function closeHtmlBox(run: HtmlBoxRun): void {
  if (live.has(run)) {
    run.holder = null
    drop(run)
  }
}

/** Ends the pages waiting for a document that is no longer open. */
export function closeHtmlBoxesOf(isOpen: (document: string) => boolean): void {
  for (const [run, entry] of live) {
    if (entry.bench && entry.document !== null && !isOpen(entry.document)) {
      drop(run)
    }
  }
}
