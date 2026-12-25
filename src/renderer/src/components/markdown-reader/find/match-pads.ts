import './match-pads.css'

const READER = '.markdown-reader, .share-reader'
/** These scroll sideways, and cut off what is outside. */
const CUTS_OFF = 'pre, .tableWrapper, .katex-display'
/** With more than this, drawing each is slow; the words still have their flat color. */
const MOST = 500
/** What is over the text at its top, while something is looked for. */
const BAR = 60

type Pads = {
  layer: HTMLElement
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
  const box = range.startContainer.parentElement?.closest(CUTS_OFF)?.getBoundingClientRect()
  for (const rect of range.getClientRects()) {
    const left = Math.max(rect.left, box?.left ?? -Infinity)
    const right = Math.min(rect.right, box?.right ?? Infinity)
    if (right <= left) {
      continue
    }
    const last = lines.at(-1)
    const shared = last ? Math.min(rect.bottom, last.bottom) - Math.max(rect.top, last.top) : 0
    if (last && shared > Math.min(rect.height, last.height) / 2) {
      const from = Math.min(left, last.left)
      const top = Math.min(rect.top, last.top)
      lines[lines.length - 1] = new DOMRect(
        from,
        top,
        Math.max(right, last.right) - from,
        Math.max(rect.bottom, last.bottom) - top
      )
    } else {
      lines.push(new DOMRect(left, rect.top, right - left, rect.height))
    }
  }
  return lines
}

function placeIn(pads: Pads): void {
  const { layer, ranges, active } = pads
  // All is measured before anything moves: in turns, each would lay the text out again.
  const origin = layer.getBoundingClientRect()
  const boxes = [
    ...ranges.filter((range) => range !== active).map((range) => ({ range, isActive: false })),
    ...(active ? [{ range: active, isActive: true }] : [])
  ].flatMap(({ range, isActive }) =>
    // Text in a drawing is too small for it.
    range.startContainer.parentElement?.closest('svg')
      ? []
      : linesOf(range).map((line) => ({ line, isActive }))
  )
  while (layer.childElementCount > boxes.length) {
    layer.lastElementChild?.remove()
  }
  boxes.forEach(({ line, isActive }, index) => {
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

/** `::highlight()` has square corners only: a rounded box under each match, a little larger, hides them. */
export function padMatches(owner: object, root: HTMLElement, ranges: readonly Range[]): void {
  clearMatchPads(owner)
  const body = root.closest<HTMLElement>('.markdown-body') ?? root
  if (ranges.length === 0 || ranges.length > MOST || !body.closest(READER)) {
    return
  }
  const layer = document.createElement('div')
  layer.className = 'markdown-reader-matches'
  layer.ariaHidden = 'true'
  layer.dataset.orcaExportHide = 'true'
  let frame = 0
  const pads: Pads = {
    layer,
    ranges,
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
      body.removeEventListener('scroll', pads.place, true)
      layer.remove()
    }
  }
  const sizes = new ResizeObserver(pads.place)
  body.append(layer)
  sizes.observe(body)
  body.addEventListener('scroll', pads.place, { capture: true, passive: true })
  padsOf.set(owner, pads)
  placeIn(pads)
}

export function padActiveMatch(owner: object, active: Range | undefined): void {
  const pads = padsOf.get(owner)
  if (pads) {
    pads.active = active
    placeIn(pads)
  }
}

/** In a reader the text stays where it is while the next match is on the screen already. */
export function isMatchInView(match: Range): boolean {
  const scroller = match.startContainer.parentElement?.closest(
    ':is(.markdown-reader, .share-reader) .markdown-preview'
  )
  const rect = match.getBoundingClientRect()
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
