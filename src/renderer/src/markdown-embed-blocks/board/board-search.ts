import type { PanZoomPoint, PanZoomSize } from '../../../../shared/document-preview/pan-zoom-view'
import {
  drawnLines,
  NOT_DRAWN_HERE,
  TEXTS
} from '../../../../shared/markdown-embed-blocks/board/board-text'
import type { DrawnBoard } from './BoardTools'

/** One text of a drawing and where it is, in the drawing's own pixels. */
export type BoardText = PanZoomPoint & PanZoomSize & { words: string; fontSize: number }

/** Room around a found text, so that its mark does not touch the letters. */
const MARGIN = 3

/** A long text breaks where its box ends, which is nothing a reader would type. */
const folded = (words: string): string => words.replace(/\s+/g, '').toLowerCase()

function fontSizeOf(text: SVGGraphicsElement): number {
  const { fontSize } = getComputedStyle(text.querySelector('*') ?? text)
  const toScreen = text.getScreenCTM()
  return Number.parseFloat(fontSize) * (toScreen ? Math.hypot(toScreen.a, toScreen.b) : 1)
}

/** Everything written on a board, the way it is read: line after line, from the left. */
export function readBoardTexts({ root, view }: DrawnBoard): BoardText[] {
  const { left, top } = root.getBoundingClientRect()
  const { scale } = view.placement()
  return Array.from(root.querySelectorAll(TEXTS))
    .filter((text) => text instanceof SVGGraphicsElement)
    .filter((text) => !text.closest(NOT_DRAWN_HERE))
    .map((text) => {
      const box = text.getBoundingClientRect()
      return {
        words: folded(drawnLines(text).join('')),
        fontSize: fontSizeOf(text) / scale,
        x: (box.left - left) / scale - MARGIN,
        y: (box.top - top) / scale - MARGIN,
        width: box.width / scale + 2 * MARGIN,
        height: box.height / scale + 2 * MARGIN
      }
    })
    .sort((a, b) => a.y - b.y || a.x - b.x)
}

export function textsWith(texts: readonly BoardText[], query: string): BoardText[] {
  const wanted = folded(query)
  return wanted === '' ? [] : texts.filter(({ words }) => words.includes(wanted))
}
