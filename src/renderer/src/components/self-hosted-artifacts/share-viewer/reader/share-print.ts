import { flushSync } from 'react-dom'
import { setPrinting } from '@/markdown-embed-blocks/use-printing'
import { toastWhile } from '../share-toast'
import { isShareThemeDark } from './share-theme'

const DRAWINGS_MS = 600
/** Charts of a page that has just started grow for a while, and its pictures are on their way. */
const PAGES_MS = 2_000
const THERE_WITHIN_MS = 15_000
const LOOK_AGAIN_MS = 100
const PAGE = '[data-page-block]'
const DRAWING = '[data-board-block]'
/** Not read yet, or not drawn yet. */
const TO_COME = `${PAGE}:not([data-html-box]), ${PAGE}[data-html-box="loading"], [data-picture-coming]`

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/** Where the frame of a page stands, and the place it fills there. */
function placeOf(block: Element): { slot: HTMLElement; place: Element } | null {
  const slot = block.querySelector('iframe')?.parentElement
  return slot && block.lastElementChild ? { slot, place: block.lastElementChild } : null
}

/** The browser draws only the pages in the window: the others are put there, where nobody sees them. */
function drawPagesOutOfSight(staged: Set<HTMLElement>): void {
  for (const block of document.querySelectorAll(PAGE)) {
    const found = placeOf(block)
    if (!found) {
      continue
    }
    const { slot, place } = found
    const { top, bottom, width, height } = place.getBoundingClientRect()
    if (staged.has(slot) || bottom < 0 || top > window.innerHeight) {
      staged.add(slot)
      const scale = Math.min(1, window.innerWidth / width, window.innerHeight / height)
      slot.style.cssText = `position:fixed;inset:0 auto auto 0;width:${width}px;height:${height}px;scale:${scale};transform-origin:0 0;opacity:0;z-index:-1;pointer-events:none`
    }
  }
}

async function whenAllIsThere(): Promise<void> {
  const staged = new Set<HTMLElement>()
  const isAnyNew = document.querySelector(TO_COME) !== null
  const until = performance.now() + THERE_WITHIN_MS
  try {
    do {
      drawPagesOutOfSight(staged)
      await wait(LOOK_AGAIN_MS)
    } while (document.querySelector(TO_COME) && performance.now() < until)
    drawPagesOutOfSight(staged)
    await wait(isAnyNew ? PAGES_MS : DRAWINGS_MS)
  } finally {
    staged.forEach((slot) => slot.removeAttribute('style'))
  }
}

/** Made as wide as paper, and then half as large, it is still higher than a page. */
const PAPER_WIDTH = 684
const TALL = 1_660

function markTallDrawings(): void {
  for (const block of document.querySelectorAll('[data-board-block][data-diagram]')) {
    const size = block.querySelector<SVGSVGElement>('.mermaid-block > svg')?.viewBox.baseVal
    const isTall = size && size.height * Math.min(1, PAPER_WIDTH / size.width) > TALL
    block.toggleAttribute('data-tall', Boolean(isTall))
    // It begins on the next page, and its heading cannot come along.
    block
      .closest('.markdown-body > *')
      ?.previousElementSibling?.toggleAttribute('data-before-tall', Boolean(isTall))
  }
}

/** A page is not laid out again for paper: it is printed as wide as it is here, made smaller. */
function keepPageSizes(): void {
  for (const block of document.querySelectorAll<HTMLElement>(PAGE)) {
    const frame = block.querySelector('iframe')
    if (frame) {
      block.style.setProperty('--page-width', `${frame.clientWidth}`)
      block.style.setProperty('--page-height', `${frame.clientHeight}`)
    }
  }
}

export function installSharePrint(): void {
  window.addEventListener('beforeprint', keepPageSizes)
  window.addEventListener('beforeprint', markTallDrawings)
}

/** On paper it is light and all of it is there, which takes the drawings and pages a moment. */
export async function printSharePage(preparing: string): Promise<void> {
  const slow = isShareThemeDark() ? `${PAGE}, ${TO_COME}, ${DRAWING}` : `${PAGE}, ${TO_COME}`
  const takesTime = document.querySelector(slow) !== null
  flushSync(() => setPrinting(true))
  if (takesTime) {
    await toastWhile(preparing, whenAllIsThere())
  }
  window.print()
}
