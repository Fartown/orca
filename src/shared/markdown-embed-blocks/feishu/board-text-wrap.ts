import { boardCharacterWidths, boardKernedWidth } from './board-text-measure'
import type { BoardListItem, BoardParagraph, BoardTextRun } from './board-text-runs'

const NOT_AT_START = /^(?:[,.!?:;)\]}%=℃°，。、！？：；）】》〉」』”…ー々]|\p{Mn}|\p{Cf})/u
// A single quotation mark holds on to what is on both sides of it, whichever way it faces.
const NOT_AT_END = /(?:[([{（【《〈「『“‘’]|\p{Cf})$/u
const SINGLE_QUOTE = /^[‘’]/
const SPACES = /^[ \t]+$/
const ENDS_IN_SPACE = /\s$/
/** One Chinese character, one run of spaces or dashes, or one word a line may end after. */
const UNIT =
  /[ \t]+|—+|[^\s—\u2e80-\u{10ffff}“”‘’]+?(?:[/\-?]+|(?=[\s—\u2e80-\u{10ffff}“”‘’]|$))|./gsu

export type BoardTextLine = {
  runs: BoardTextRun[]
  /** From where the text of the note starts. */
  indent: number
  width: number
  /** For the first line of a list item. */
  item: BoardListItem | null
  isQuote: boolean
}

/** Where the text of a list item starts, and each level further on, in font sizes. */
const LIST_INDENT = 1.665
const LEVEL_INDENT = 1.38955
/** The room for the bar along a quotation, a list in which starts closer to it. */
const QUOTE_INDENT = 10
const QUOTED_LIST_INDENT = 2

type Character = { text: string; run: BoardTextRun; width: number }

/** Feishu drops what is left of a width after two digits, which decides the closest calls. */
const measured = (width: number): number => Math.floor(width * 100 + 0.0001) / 100

const charactersOf = (runs: readonly BoardTextRun[], fontSize: number): Character[] =>
  runs.flatMap((run) => {
    const widths = boardCharacterWidths(run.text, run.bold)
    return Array.from(run.text, (text, index) => ({
      text,
      run,
      width: measured(widths[index] * fontSize)
    }))
  })

/** How many characters each piece has that a line can end after. */
function unitsOf(characters: readonly Character[]): number[] {
  const units: string[] = []
  for (const [unit] of characters
    .map(({ text }) => text)
    .join('')
    .matchAll(UNIT)) {
    const last = units.at(-1) ?? ''
    // Spaces belong to what they follow, and take their room even where the line ends.
    const goesOn =
      SPACES.test(unit) ||
      NOT_AT_START.test(unit) ||
      (!ENDS_IN_SPACE.test(last) && (NOT_AT_END.test(last) || SINGLE_QUOTE.test(unit)))
    if (last && goesOn) {
      units[units.length - 1] = last + unit
    } else {
      units.push(unit)
    }
  }
  return units.map((unit) => Array.from(unit).length)
}

const widthOf = (characters: readonly Character[]): number =>
  characters.reduce((total, { width }) => total + width, 0)

const wordsWidthOf = (characters: readonly Character[]): number =>
  characters.reduce((total, { text, width }) => total + boardKernedWidth(text, width), 0)

const isSpace = (character: Character | undefined): boolean => character?.text.trim() === ''

function withoutEndSpaces(characters: readonly Character[]): Character[] {
  let end = characters.length
  while (end > 0 && isSpace(characters[end - 1])) {
    end -= 1
  }
  return characters.slice(0, end)
}

function wrapCharacters(characters: readonly Character[], width: number): Character[][] {
  const lines: Character[][] = []
  let line: Character[] = []
  let at = 0
  for (const count of unitsOf(characters)) {
    const unit = characters.slice(at, at + count)
    at += count
    if (wordsWidthOf(line) + wordsWidthOf(unit) <= width) {
      line.push(...unit)
      continue
    }
    if (withoutEndSpaces(line).length > 0) {
      lines.push(line)
      line = []
    }
    // A word longer than the line is cut where it has to be.
    for (const character of unit) {
      if (line.length > 0 && !isSpace(character) && widthOf(line) + character.width > width) {
        lines.push(line)
        line = []
      }
      line.push(character)
    }
  }
  return [...lines, line].map(withoutEndSpaces)
}

function runsOf(characters: readonly Character[]): BoardTextRun[] {
  const runs: { run: BoardTextRun; text: string }[] = []
  for (const { run, text } of characters) {
    const last = runs.at(-1)
    if (last?.run === run) {
      last.text += text
    } else {
      runs.push({ run, text })
    }
  }
  return runs.map(({ run, text }) => ({ ...run, text }))
}

/** Text broken into lines the way a board breaks it. */
export function wrapBoardText(
  paragraphs: readonly BoardParagraph[],
  width: number,
  fontSize: number
): BoardTextLine[] {
  return paragraphs.flatMap(({ runs, list, isQuote }) => {
    const besideBar = isQuote ? (list ? QUOTED_LIST_INDENT : QUOTE_INDENT) : 0
    const indent = besideBar + (list ? (LIST_INDENT + list.level * LEVEL_INDENT) * fontSize : 0)
    return wrapCharacters(charactersOf(runs, fontSize), width - indent).map((line, index) => ({
      runs: runsOf(line),
      indent,
      width: widthOf(line),
      item: index === 0 ? list : null,
      isQuote
    }))
  })
}
