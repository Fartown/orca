import type { HtmlBoxSnapshot } from '../../../shared/markdown-embed-blocks/html-box-messages'

/** Between the margins of an exported document. */
export const PAPER_WIDTH = 650
const PAPER_HEIGHT = 970
/** What stands above a page on its first sheet, a heading as a rule. */
const ABOVE = 170

const LOADS_WITHIN_MS = 5_000
/** How much taller lines come out at most when their height is rounded to whole pixels. */
const ROUNDING = 1.04

const PICTURES = 'img, svg, canvas, video, input, select, textarea, button'

/** The top and bottom of every line of text and every picture, from the top down. */
function linesOf(page: Document): { top: number; bottom: number }[] {
  const boxes = Array.from(page.querySelectorAll(PICTURES), (node) => node.getBoundingClientRect())
  const texts = page.createTreeWalker(page.body, NodeFilter.SHOW_TEXT)
  const range = page.createRange()
  while (texts.nextNode()) {
    range.selectNode(texts.currentNode)
    if (range.toString().trim()) {
      boxes.push(...range.getClientRects())
    }
  }
  return boxes.filter((box) => box.height > 0).sort((one, other) => one.top - other.top)
}

/** How far down a page is cut to go on on another sheet: between two lines, not through one. */
function cutsOf(page: Document, height: number, scale: number): number[] {
  const first = (PAPER_HEIGHT - ABOVE) * scale
  if (height <= first) {
    return []
  }
  const gaps: { from: number; to: number }[] = []
  let below = 0
  for (const { top, bottom } of linesOf(page)) {
    if (top > below) {
      gaps.push({ from: below, to: top })
    }
    below = Math.max(below, bottom)
  }
  const cuts: number[] = []
  let start = 0
  for (let room = first; height - start > room; room = PAPER_HEIGHT * scale) {
    const end = start + room
    const gap = gaps.findLast(({ from }) => from <= end && from > start + room / 2)
    start = gap ? Math.min(end, (gap.from + gap.to) / 2) : end
    cuts.push(start)
  }
  return cuts
}

/** Lays a page out as paper does, to say how tall it is there and where it can be cut. */
async function measure({ html, width, height }: HtmlBoxSnapshot): Promise<number[]> {
  const frame = document.createElement('iframe')
  // It can be read, and runs nothing.
  frame.sandbox.add('allow-same-origin')
  frame.inert = true
  frame.srcdoc = html
  // Paper has whole pixels only; a dense screen rounds the height of a line to parts of one.
  frame.style.cssText = `position:fixed;top:0;left:0;z-index:-1;opacity:0;width:${width}px;height:${height}px;zoom:${1 / window.devicePixelRatio}`
  document.body.append(frame)
  try {
    await new Promise((resolve) => {
      frame.addEventListener('load', resolve)
      setTimeout(resolve, LOADS_WITHIN_MS)
    })
    const page = frame.contentDocument
    if (!page) {
      return [height]
    }
    const tall = Math.min(page.documentElement.scrollHeight, height * ROUNDING)
    return [...cutsOf(page, tall, Math.max(1, width / PAPER_WIDTH)), tall]
  } finally {
    frame.remove()
  }
}

/** A page drawn as wide as paper at most, on as many sheets as it takes. */
export async function sheetsOf(page: HtmlBoxSnapshot): Promise<HTMLElement> {
  const { html, width } = page
  const sheets = document.createElement('div')
  sheets.dataset.embedBlock = ''
  sheets.style.margin = '12px 0'
  const ends = await measure(page)
  const height = ends.at(-1) ?? page.height
  let top = 0
  for (const end of ends) {
    const sheet = document.createElement('div')
    // Contained, it is never cut in two, however tall the page is that it shows a part of.
    sheet.style.cssText = `container-type:size;width:min(100%,${width}px);aspect-ratio:${width}/${end - top};overflow:hidden`
    const frame = document.createElement('iframe')
    frame.srcdoc = html
    frame.style.cssText = `display:block;width:${width}px;height:${height}px;border:0;color-scheme:light;transform-origin:0 0;transform:scale(calc(100cqw / ${width}px)) translateY(${-top}px)`
    sheet.append(frame)
    sheets.append(sheet)
    top = end
  }
  return sheets
}
