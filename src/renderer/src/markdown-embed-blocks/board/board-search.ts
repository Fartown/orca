import type { PanZoomPoint, PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import {
  drawnLines,
  NOT_DRAWN_HERE,
  TEXTS
} from '../../../../shared/markdown-embed-blocks/board/board-text'
import {
  SECTION_TITLE,
  sectionTitles
} from '../../../../shared/markdown-embed-blocks/board/board-titles'
import type { DrawnBoard } from './BoardTools'

type Box = PanZoomPoint & PanZoomSize
/** One text of a drawing, and where it is at a scale, in the drawing's own pixels. */
export type BoardText = {
  words: string
  /** Null for one that is as large on screen at any scale. */
  fontSize: number | null
  box: (scale: number) => Box
}

/** Room around a found text, so that its mark does not touch the letters. */
const MARGIN = 3

/** A long text breaks where its box ends, which is nothing a reader would type. */
const folded = (words: string): string => words.replace(/\s+/g, '').toLowerCase()

function fontSizeOf(text: SVGGraphicsElement): number {
  const { fontSize } = getComputedStyle(text.querySelector('*') ?? text)
  const toScreen = text.getScreenCTM()
  return Number.parseFloat(fontSize) * (toScreen ? Math.hypot(toScreen.a, toScreen.b) : 1)
}

const withMargin = ({ x, y, width, height }: Box, margin: number): Box => ({
  x: x - margin,
  y: y - margin,
  width: width + 2 * margin,
  height: height + 2 * margin
})

/** Everything written on a board, the way it is read: line after line, from the left. */
export function readBoardTexts({ root, view }: DrawnBoard): BoardText[] {
  const { left, top } = root.getBoundingClientRect()
  const { scale } = view.placement()
  const titles = sectionTitles(root)
  const isTitle = (text: Element): boolean =>
    titles.length > 0 && text.closest(`[${SECTION_TITLE}]`) !== null
  const texts = Array.from(root.querySelectorAll(TEXTS))
    .filter((text) => text instanceof SVGGraphicsElement)
    .filter((text) => !text.closest(NOT_DRAWN_HERE) && !isTitle(text))
    .map((text): BoardText => {
      const { x, y, width, height } = text.getBoundingClientRect()
      const box = withMargin(
        {
          x: (x - left) / scale,
          y: (y - top) / scale,
          width: width / scale,
          height: height / scale
        },
        MARGIN
      )
      return {
        words: folded(drawnLines(text).join('')),
        fontSize: fontSizeOf(text) / scale,
        box: () => box
      }
    })
  const named = titles.map(({ words, place }): BoardText => ({
    words: folded(words),
    fontSize: null,
    box: (at) => withMargin(place(at), MARGIN / at)
  }))
  return [...texts, ...named].sort((one, other) => {
    const [a, b] = [one.box(scale), other.box(scale)]
    return a.y - b.y || a.x - b.x
  })
}

export function textsWith(texts: readonly BoardText[], query: string): BoardText[] {
  const wanted = folded(query)
  return wanted === '' ? [] : texts.filter(({ words }) => words.includes(wanted))
}
