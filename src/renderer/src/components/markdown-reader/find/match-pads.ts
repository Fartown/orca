import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { drawnBoxes, drawnTextOf, shownRect } from './drawn-words'
import { inDocument } from './match-order'
import './match-pads.css'

const READER = '.markdown-reader, .share-reader'
/** These have a ground of their own, and some scroll sideways: the boxes are in them, the others in the text. */
const HOSTS =
  'pre, .tableWrapper, .katex-display, [data-callout], .share-properties > dl, .markdown-body'
/** With more than this, only the active one has a box: the words still have their flat color. */
const MOST = 500
/** What is over the text at its top, while something is looked for. */
const BAR = 80

type Pads = {
  layers: Map<Element, HTMLElement>
  drawn: SVGRectElement[]
  ranges: readonly Range[]
  active: Range | undefined
  place: () => void
  stop: () => void
}
const padsOf = new Map<object, Pads>()

const isLayer = (node: Node): boolean =>
  node instanceof Element && node.classList.contains('markdown-reader-matches')

/** Whether a change of the text is only of these boxes. */
export const isOfMatchPads = ({ target, addedNodes, removedNodes }: MutationRecord): boolean =>
  isLayer(target) ||
  (addedNodes.length + removedNodes.length > 0 && [...addedNodes, ...removedNodes].every(isLayer))

/** One box for each line that the words are on, also when a link or bold text takes them apart. */
function linesOf(range: Range): DOMRect[] {
  const lines: DOMRect[] = []
  for (const rect of range.getClientRects()) {
    if (rect.width === 0) {
      continue
    }
    const last = lines.at(-1)
    const shared = last ? Math.min(rect.bottom, last.bottom) - Math.max(rect.top, last.top) : 0
    if (last && shared > Math.min(rect.height, last.height) / 2) {
      const from = Math.min(rect.left, last.left)
      const top = Math.min(rect.top, last.top)
      lines[lines.length - 1] = new DOMRect(
        from,
        top,
        Math.max(rect.right, last.right) - from,
        Math.max(rect.bottom, last.bottom) - top
      )
    } else {
      lines.push(rect)
    }
  }
  return lines
}

/** In the drawing itself, so that they move and grow with it. */
function markDrawn(pads: Pads): void {
  pads.drawn.forEach((mark) => mark.remove())
  const { ranges, active } = pads
  const marks = (active && !ranges.includes(active) ? [...ranges, active] : ranges).flatMap(
    (range) => {
      const text = drawnTextOf(range)
      return text
        ? drawnBoxes(text, range).map((box) => ({ text, box, isActive: range === active }))
        : []
    }
  )
  pads.drawn = marks.map(({ text, box: { x, y, width, height }, isActive }) => {
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
    mark.dataset.found = isActive ? 'now' : ''
    const transform = text.getAttribute('transform')
    const place = { x, y, width, height, rx: 3, ...(transform && { transform }) }
    Object.entries(place).forEach(([name, value]) => mark.setAttribute(name, String(value)))
    text.before(mark)
    return mark
  })
}

/** The layer that the box of `range` is in; none for the words of a drawing, which has its own. */
function layerFor({ layers }: Pads, range: Range): HTMLElement | null {
  const host = range.startContainer.parentElement?.closest(`svg, ${HOSTS}`)
  if (!host || host.localName === 'svg') {
    return null
  }
  const known = layers.get(host)
  if (known) {
    return known
  }
  const layer = document.createElement('div')
  layer.className = 'markdown-reader-matches'
  layer.ariaHidden = 'true'
  layer.dataset.orcaExportHide = 'true'
  // First, as the last element of a box has no space below it.
  host.prepend(layer)
  layers.set(host, layer)
  return layer
}

function placeIn(pads: Pads): void {
  markDrawn(pads)
  const { ranges, active } = pads
  const boxes = new Map<HTMLElement, { range: Range; isActive: boolean }[]>()
  const add = (range: Range, isActive: boolean): void => {
    const layer = layerFor(pads, range)
    if (layer) {
      const known = boxes.get(layer) ?? []
      known.push({ range, isActive })
      boxes.set(layer, known)
    }
  }
  ranges.forEach((range) => range !== active && add(range, false))
  if (active) {
    add(active, true)
  }
  // All is measured before anything moves: in turns, each would lay the text out again.
  const measured = [...pads.layers.values()].map((layer) => ({
    layer,
    origin: layer.getBoundingClientRect(),
    lines: (boxes.get(layer) ?? []).flatMap(({ range, isActive }) =>
      linesOf(range).map((line) => ({ line, isActive }))
    )
  }))
  for (const { layer, origin, lines } of measured) {
    while (layer.childElementCount > lines.length) {
      layer.lastElementChild?.remove()
    }
    lines.forEach(({ line, isActive }, index) => {
      const known = layer.children[index]
      const pad = known instanceof HTMLElement ? known : document.createElement('span')
      pad.classList.toggle('is-active', isActive)
      pad.style.left = `${line.left - origin.left}px`
      pad.style.top = `${line.top - origin.top}px`
      pad.style.width = `${line.width}px`
      pad.style.height = `${line.height}px`
      if (!known) {
        layer.append(pad)
      }
    })
  }
}

/** `::highlight()` has square corners only: a rounded box under each match, a little larger, hides them. */
export function padMatches(owner: object, root: HTMLElement, ranges: readonly Range[]): void {
  clearMatchPads(owner)
  const body = root.closest<HTMLElement>('.markdown-body') ?? root
  if (ranges.length === 0 || !body.closest(READER)) {
    return
  }
  let frame = 0
  const pads: Pads = {
    layers: new Map(),
    drawn: [],
    ranges: ranges.length > MOST ? ranges.filter(drawnTextOf) : ranges,
    active: undefined,
    place: () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0
        placeIn(pads)
      })
    },
    stop: () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      pads.layers.forEach((layer) => layer.remove())
      pads.drawn.forEach((mark) => mark.remove())
    }
  }
  const sizes = new ResizeObserver(pads.place)
  sizes.observe(body)
  padsOf.set(owner, pads)
  placeIn(pads)
}

export function padActiveMatch(owner: object, active: Range | undefined): void {
  const pads = padsOf.get(owner)
  if (!pads) {
    return
  }
  const isStep = pads.active !== undefined && pads.active !== active
  pads.active = active
  placeIn(pads)
  // The eye has to find where it went.
  if (isStep && !readPrefersReducedMotion()) {
    for (const layer of pads.layers.values()) {
      for (const pad of layer.querySelectorAll('.is-active')) {
        pad.animate({ opacity: [0, 1], scale: ['1.5', '1'] }, { duration: 200, easing: 'ease-out' })
      }
    }
  }
}

/** In a reader the text stays where it is while the next match is on the screen already. */
export function isMatchInView(match: Range): boolean {
  const at = inDocument(match.startContainer)
  const element = at instanceof Element ? at : at.parentElement
  const scroller = element?.closest('.markdown-reader .markdown-preview')
  const rect = shownRect(match)
  if (!scroller || rect.height === 0) {
    return false
  }
  const { top, bottom } = scroller.getBoundingClientRect()
  return rect.top >= top + BAR && rect.bottom <= bottom - 24
}

export function clearMatchPads(owner: object): void {
  padsOf.get(owner)?.stop()
  padsOf.delete(owner)
}
