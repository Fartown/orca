import { BOARD_LINE_HEIGHT } from './board-text-measure'
import type { BoardParagraph } from './board-text-runs'
import { wrapBoardText, type BoardTextLine } from './board-text-wrap'

// Parts of the note's width, of its shorter side, and of its shorter side again.
const LARGEST_TEXT = 0.15
const PADDING = 0.05
const AUTHOR = 0.15
const SMALLEST_TEXT = 4
/** How often Feishu halves the sizes that are left, and how far it lets a line reach over. */
const HALVINGS = 6
const LINE_TOLERANCE = 1
/** Above and below a quotation. */
const QUOTE_MARGIN = 4

/** `top` is from the top of the note. */
export type BoardStickyLine = BoardTextLine & { top: number }

export type BoardStickyLayout = {
  fontSize: number
  lines: BoardStickyLine[]
  padding: number
}

function stackLines(
  lines: readonly BoardTextLine[],
  fontSize: number
): { lines: BoardStickyLine[]; height: number } {
  let height = 0
  let isQuote = false
  const besideQuote = (next: boolean): void => {
    height += next === isQuote ? 0 : QUOTE_MARGIN
    isQuote = next
  }
  const stacked = lines.map((line) => {
    besideQuote(line.isQuote)
    const top = height
    height += fontSize * BOARD_LINE_HEIGHT
    return { ...line, top }
  })
  besideQuote(false)
  return { lines: stacked, height }
}

/** Feishu ignores the font size of a note: the text is as large as still fits on it. */
export function layoutBoardSticky(note: {
  width: number
  height: number
  paragraphs: readonly BoardParagraph[]
  /** Whoever wrote the note is named on a line at the bottom. */
  hasAuthor: boolean
  verticalAlign: string | undefined
}): BoardStickyLayout {
  const side = Math.min(note.width, note.height)
  const padding = side * PADDING
  const space = note.height - padding * 2 - (note.hasAuthor ? side * AUTHOR : 0)
  const setAt = (size: number): ReturnType<typeof stackLines> =>
    stackLines(
      wrapBoardText(note.paragraphs, note.width - padding * 2 + LINE_TOLERANCE, size),
      size
    )

  let fontSize = Math.max(SMALLEST_TEXT, note.width * LARGEST_TEXT)
  if (setAt(fontSize).height > space) {
    let tooLarge = fontSize
    fontSize = SMALLEST_TEXT
    for (let step = 0; step < HALVINGS; step += 1) {
      const size = (fontSize + tooLarge) / 2
      if (setAt(size).height > space) {
        tooLarge = size
      } else {
        fontSize = size
      }
    }
  }
  const { lines, height } = setAt(fontSize)
  const free = Math.max(0, space - height)
  const above = note.verticalAlign === 'top' ? 0 : note.verticalAlign === 'bottom' ? free : free / 2
  return {
    fontSize,
    lines: lines.map((line) => ({ ...line, top: line.top + padding + above })),
    padding
  }
}
