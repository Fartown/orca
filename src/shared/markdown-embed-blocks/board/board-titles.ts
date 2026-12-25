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
const ABOVE = { fontSize: 14, left: 0, top: -30, height: 22, baseline: 17.33 }
const INSIDE = { fontSize: 12, left: 4, top: 4, height: 20, baseline: 15.43 }
const INSIDE_UP_TO = 0.3
const PADDING = 4
const NARROWEST = 40
const THINNEST_FRAME = 0.7
const FONTS = "'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif"

type ShownTitle = Box & { words: string; fontSize: number; baseline: number }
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

/** How the title of a section is shown that is `width` pixels wide on screen; null where it is not. */
function sectionTitleAt(title: MeasuredTitle, width: number, scale: number): ShownTitle | null {
  if (width < NARROWEST) {
    return null
  }
  const { fontSize, left, top, height, baseline } = scale > INSIDE_UP_TO ? ABOVE : INSIDE
  const room = width - 2 * left - 2 * PADDING
  // One that is cut takes all the room there is.
  const wide = Math.min(title.width * fontSize, room) + 2 * PADDING
  const words = cutTo(title, room / fontSize)
  return { words, fontSize, baseline, x: left, y: top, width: wide, height }
}

function frameOf(section: Element): SVGRectElement | null {
  const frame = section.querySelector(':scope > rect')
  return frame instanceof SVGRectElement ? frame : null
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

function drawTitle(group: Element, { words, fontSize, baseline, height }: ShownTitle): Element {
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

function createTitle(section: Element, frame: SVGRectElement) {
  const title = measured(section.getAttribute(SECTION_TITLE) ?? '')
  const line = Number.parseFloat(frame.getAttribute('stroke-width') ?? '') || 0
  // The line of a section lies within it, so its frame starts half a line further in.
  const width = frame.width.baseVal.value + 2 * frame.x.baseVal.value
  const { a: unit, e: left, f: top } = frame.getCTM() ?? new DOMMatrix()
  const group = draw(section, 'g', { [LIVE]: '' })
  let looks = ''
  let box: Element | null = null
  const at = (scale: number): ShownTitle | null =>
    sectionTitleAt(title, width * unit * scale, scale)
  return {
    words: title.words,
    /** Where it is, in the drawing's own pixels; a section too small for a title is marked itself. */
    place(scale: number): Box {
      const shown = at(scale)
      return shown
        ? {
            x: left + shown.x / scale,
            y: top + shown.y / scale,
            width: shown.width / scale,
            height: shown.height / scale
          }
        : { x: left, y: top, width: width * unit, height: frame.height.baseVal.value * unit }
    },
    show(scale: number, isCut: boolean): void {
      const shown = at(scale)
      const pixel = 1 / (scale * unit)
      frame.style.strokeWidth = line < THINNEST_FRAME * pixel ? `${THINNEST_FRAME * pixel}` : ''
      if (!shown) {
        group.replaceChildren()
        looks = ''
        return
      }
      // In the document a drawing ends at its edge, and with it what stands above its first section.
      const y = isCut ? Math.max(shown.y, -top * scale) : shown.y
      group.setAttribute('transform', `scale(${pixel}) translate(${shown.x} ${y})`)
      if (looks !== `${shown.fontSize} ${shown.words}`) {
        looks = `${shown.fontSize} ${shown.words}`
        box = drawTitle(group, shown)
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
 * board is shown. Files from before sections carried their titles keep the ones drawn in them.
 */
export function followSectionTitles(root: SVGSVGElement, view: BoardView): () => void {
  const titles = Array.from(root.querySelectorAll(SECTION)).flatMap((section) => {
    const frame = frameOf(section)
    return frame ? createTitle(section, frame) : []
  })
  if (titles.length === 0) {
    return () => undefined
  }
  let shown = ''
  const follow = (): void => {
    const { scale } = view.placement()
    const isCut = !view.isFilling()
    if (scale > 0 && shown !== `${scale} ${isCut}`) {
      shown = `${scale} ${isCut}`
      titles.forEach((title) => title.show(scale, isCut))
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
