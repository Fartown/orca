import type { PanZoomPoint, PanZoomSize } from '../../document-preview/pan-zoom-view'
import { boardCharacterWidths, boardTextWidth, narrowTextWidth } from '../feishu/board-text-measure'
import type { BoardView } from './board-view'

type Box = PanZoomPoint & PanZoomSize

/** On the group of a whiteboard's section: its whole title. The one drawn in the file is cut at 100%. */
export const SECTION_TITLE = 'data-section-title'
const SECTION = `g[${SECTION_TITLE}]`
/** On a drawing while the titles shown in it are ours, and on each of those. */
const LIVE = 'data-live-titles'
export const SECTION_TITLE_STYLE = `svg[${LIVE}]{overflow:visible}svg[${LIVE}] ${SECTION}>g:not([id],[${LIVE}]){display:none}`

/** Feishu's own measures, in pixels of the screen from the section's corner. */
const TITLE = { fontSize: 14, top: -30, height: 22, baseline: 17.33 }
const PADDING = 4
const NARROWEST = 40
const THINNEST_FRAME = 0.7
const FONTS = "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif"

/** Measured as large as Feishu makes it. */
type ShownTitle = { words: string; width: number }
/** A title with how wide its letters are at a font size of 1, which zooming asks for in every frame. */
type MeasuredTitle = { words: string; letters: readonly number[]; width: number }

const CUT = '...'
const CUT_WIDTH = boardTextWidth(CUT, true)

const measured = (words: string): MeasuredTitle => ({
  words,
  letters: boardCharacterWidths(words, true),
  width: boardTextWidth(words, true)
})

/** As much of a title as there is room for, at a font size of 1. */
function cutTo({ words, letters, width }: MeasuredTitle, room: number): string {
  if (width <= room) {
    return words
  }
  let left = room - CUT_WIDTH
  const end = letters.findIndex((letter) => (left -= letter) < 0)
  return `${Array.from(words).slice(0, end).join('')}${CUT}`
}

/** How the title of a section `width` pixels wide on screen is shown; null where it is not. */
function sectionTitleAt(title: MeasuredTitle, width: number, size: number): ShownTitle | null {
  if (width < NARROWEST) {
    return null
  }
  const room = width / size - 2 * PADDING
  // One that is cut takes all the room there is.
  const wide = Math.min(title.width * TITLE.fontSize, room) + 2 * PADDING
  return { words: cutTo(title, room / TITLE.fontSize), width: wide }
}

function frameOf(section: Element): SVGRectElement | null {
  const frame = section.querySelector(':scope > rect')
  return frame instanceof SVGRectElement ? frame : null
}

/** The things on a drawing, in its own pixels. */
function boxesOf(root: SVGSVGElement): Map<Element, DOMRect> {
  const boxes = new Map<Element, DOMRect>()
  for (const element of root.querySelectorAll<SVGGraphicsElement>('g[id]')) {
    // The title in the file is not part of what a section takes.
    const drawn = element.matches(SECTION) ? frameOf(element) : element
    const matrix = drawn?.getCTM()
    if (drawn && matrix) {
      const { x, y, width, height } = drawn.getBBox()
      const corners = [
        [x, y],
        [x + width, y],
        [x, y + height],
        [x + width, y + height]
      ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(matrix))
      const lefts = corners.map((corner) => corner.x)
      const tops = corners.map((corner) => corner.y)
      const from = { x: Math.min(...lefts), y: Math.min(...tops) }
      boxes.set(
        element,
        new DOMRect(from.x, from.y, Math.max(...lefts) - from.x, Math.max(...tops) - from.y)
      )
    }
  }
  return boxes
}

/**
 * What is free above a section. What crosses its top without holding it, such as a line, does not
 * count.
 */
function roomAbove(section: Element, boxes: ReadonlyMap<Element, DOMRect>): number {
  const own = boxes.get(section)
  let room = Infinity
  for (const [element, { left, right, top, bottom }] of own ? boxes : []) {
    if (own && element !== section && right > own.left && left < own.right) {
      const holdsIt = top <= own.top && bottom >= own.bottom
      if (holdsIt || bottom <= own.top + 1) {
        room = Math.min(room, Math.max(0, own.top - (holdsIt ? top : bottom)))
      }
    }
  }
  return room
}

/** The section whose title shown here an element is part of. The title itself is not in the file. */
export function sectionTitledBy(element: Element): SVGGraphicsElement | null {
  const section = element.closest(`g[${LIVE}]`)?.parentElement
  return section instanceof SVGGraphicsElement ? section : null
}

/** What takes the place of an element: the title of a section stands beside it. */
export const bodyOf = (element: SVGGraphicsElement): SVGGraphicsElement =>
  (element.matches(SECTION) ? frameOf(element) : null) ?? element

function draw(
  parent: Element,
  name: 'g' | 'rect' | 'text',
  attributes: Record<string, string | number>
): Element {
  const drawn = parent.ownerDocument.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attributes)) {
    drawn.setAttribute(key, `${value}`)
  }
  parent.append(drawn)
  return drawn
}

function drawTitle(group: Element, words: string): Element {
  const { fontSize, baseline, height } = TITLE
  group.replaceChildren()
  // The line of its frame lies within it.
  const frame = { x: 0.5, y: 0.5, height: height - 1, rx: 2.5 }
  const box = draw(group, 'rect', { ...frame, fill: '#eff0f1', stroke: '#bbbfc4' })
  const narrow = narrowTextWidth(words, true)
  draw(group, 'text', {
    x: PADDING,
    y: baseline,
    'font-size': fontSize,
    'font-family': FONTS,
    'font-weight': 'bold',
    fill: '#646a73',
    ...(narrow === null ? {} : { lengthAdjust: 'spacingAndGlyphs', textLength: narrow * fontSize })
  }).textContent = words
  return box
}

function createTitle(
  section: Element,
  frame: SVGRectElement,
  boxes: ReadonlyMap<Element, DOMRect>
) {
  const title = measured(section.getAttribute(SECTION_TITLE) ?? '')
  const line = Number.parseFloat(frame.getAttribute('stroke-width') ?? '') || 0
  // The line of a section lies within it, so its frame starts half a line further in.
  const width = frame.width.baseVal.value + 2 * frame.x.baseVal.value
  const { a: unit, e: left, f: top } = frame.getCTM() ?? new DOMMatrix()
  const group = draw(section, 'g', { [LIVE]: '' })
  let drawnWords = ''
  let box: Element | null = null
  let size = 1
  const at = (scale: number): ShownTitle | null => sectionTitleAt(title, width * unit * scale, size)
  return {
    words: title.words,
    unit,
    /** What is free above it, in the drawing's own pixels; in the document that ends at its edge. */
    room: { inText: Math.min(roomAbove(section, boxes), top), filling: roomAbove(section, boxes) },
    /** Where it is, in the drawing's own pixels; a section too small for a title is marked itself. */
    place(scale: number): Box {
      const shown = at(scale)
      const pixels = size / scale
      return shown
        ? {
            x: left,
            y: top + TITLE.top * pixels,
            width: shown.width * pixels,
            height: TITLE.height * pixels
          }
        : { x: left, y: top, width: width * unit, height: frame.height.baseVal.value * unit }
    },
    show(scale: number, newSize: number): void {
      size = newSize
      const shown = at(scale)
      const pixel = 1 / (scale * unit)
      frame.style.strokeWidth = line < THINNEST_FRAME * pixel ? `${THINNEST_FRAME * pixel}` : ''
      if (!shown) {
        group.replaceChildren()
        drawnWords = ''
        return
      }
      group.setAttribute('transform', `scale(${pixel * size}) translate(0 ${TITLE.top})`)
      if (drawnWords !== shown.words) {
        drawnWords = shown.words
        box = drawTitle(group, shown.words)
      }
      box?.setAttribute('width', `${shown.width - 1}`)
    },
    put: () => section.append(group),
    take(): void {
      group.remove()
      frame.style.strokeWidth = ''
    }
  }
}

/**
 * How much of the size Feishu makes them the titles of a board gain with its scale, up to all of it:
 * what the tightest gap above one takes, and never less than in the file.
 */
function growthOf(titles: LiveTitles['titles'], isFilling: boolean): number {
  const room = Math.min(...titles.map((title) => title.room[isFilling ? 'filling' : 'inText']))
  const inFile = Math.min(...titles.map((title) => title.unit))
  return Math.max(inFile, room / -TITLE.top)
}

/** How large the letters of its titles are in the drawing's own pixels, while they grow with it. */
export const titleFontSize = (titles: LiveTitles['titles'], isFilling: boolean): number =>
  TITLE.fontSize * growthOf(titles, isFilling)

type LiveTitles = {
  titles: readonly ReturnType<typeof createTitle>[]
  put: () => void
  take: () => void
}
const liveTitles = new WeakMap<SVGSVGElement, LiveTitles>()

/** The titles of a drawing's sections that follow its canvas. */
export const sectionTitles = (root: SVGSVGElement): LiveTitles['titles'] =>
  liveTitles.get(root)?.titles ?? []

/** Reads a drawing the way it is in its file, which is what is copied and saved of it. */
export function asWritten<Result>(root: SVGSVGElement, read: () => Result): Result {
  const live = liveTitles.get(root)
  live?.take()
  try {
    return read()
  } finally {
    live?.put()
  }
}

/**
 * Shows the titles of a whiteboard's sections as large on screen as Feishu does, however small the
 * board is shown, as long as they cover nothing of it. Files from before sections carried their
 * titles keep the ones drawn in them.
 */
export function followSectionTitles(root: SVGSVGElement, view: BoardView): () => void {
  const sections = Array.from(root.querySelectorAll(SECTION))
  const boxes = sections.length > 0 ? boxesOf(root) : new Map<Element, DOMRect>()
  const titles = sections.flatMap((section) => {
    const frame = frameOf(section)
    return frame ? createTitle(section, frame, boxes) : []
  })
  if (titles.length === 0) {
    return () => undefined
  }
  let shown = ''
  const follow = (): void => {
    const { scale } = view.placement()
    const isFilling = view.isFilling()
    if (scale > 0 && shown !== `${scale} ${isFilling}`) {
      shown = `${scale} ${isFilling}`
      const size = Math.min(1, scale * growthOf(titles, isFilling))
      titles.forEach((title) => title.show(scale, size))
    }
  }
  const put = (): void => {
    root.setAttribute(LIVE, '')
    titles.forEach((title) => title.put())
    shown = ''
    follow()
  }
  const take = (): void => {
    root.removeAttribute(LIVE)
    titles.forEach((title) => title.take())
  }
  liveTitles.set(root, { titles, put, take })
  put()
  const stop = view.subscribe(follow)
  return () => {
    stop()
    take()
    liveTitles.delete(root)
  }
}
