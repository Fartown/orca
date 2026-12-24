import { boardTextWidth } from './board-text-measure'
import type { BoardParagraph, BoardTextRun } from './board-text-runs'

const NOT_AT_START = /^[,.!?:;)\]}%，。、！？：；）】》〉」』”’…·～]/u
const NOT_AT_END = /[([{（【《〈「『“‘]$/u
/** One Chinese character, one run of spaces, or one word with the marks a line may end after. */
const UNIT = /[ \t]+|[^\s\u2e80-\uffff“”‘’]+?(?:[/\-?]+|(?=[\s\u2e80-\uffff“”‘’]|$))|./gsu

export type BoardTextLine = {
  runs: BoardTextRun[]
  /** In font sizes, from where the text of the note starts. */
  indent: number
  width: number
  marker: string | null
}

/** The width of a list item's marker, in font sizes. */
const LIST_INDENT = 1.295

type Character = { text: string; run: BoardTextRun; width: number }

const charactersOf = (runs: readonly BoardTextRun[]): Character[] =>
  runs.flatMap((run) =>
    Array.from(run.text, (text) => ({ text, run, width: boardTextWidth(text, run.bold) }))
  )

/** How many characters each piece has that a line can end after. */
function unitsOf(characters: readonly Character[]): number[] {
  const units: string[] = []
  for (const [unit] of characters
    .map(({ text }) => text)
    .join('')
    .matchAll(UNIT)) {
    const last = units.at(-1)
    if (last !== undefined && (NOT_AT_START.test(unit) || NOT_AT_END.test(last))) {
      units[units.length - 1] = last + unit
    } else {
      units.push(unit)
    }
  }
  return units.map((unit) => Array.from(unit).length)
}

const widthOf = (characters: readonly Character[]): number =>
  characters.reduce((total, { width }) => total + width, 0)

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
    const visible = widthOf(withoutEndSpaces(unit))
    if (widthOf(line) + visible <= width) {
      line.push(...unit)
      continue
    }
    if (withoutEndSpaces(line).length > 0) {
      lines.push(line)
      line = []
    }
    if (visible <= width) {
      line = isSpace(unit[0]) ? [] : unit
      continue
    }
    // A word longer than the line is cut where it has to be.
    for (const character of unit) {
      if (line.length > 0 && widthOf(line) + character.width > width) {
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

/** Text broken into lines the way a board breaks it, `width` being in font sizes. */
export function wrapBoardText(
  paragraphs: readonly BoardParagraph[],
  width: number
): BoardTextLine[] {
  return paragraphs.flatMap(({ runs, marker, indent: level }) => {
    const indent = (level + (marker ? 1 : 0)) * LIST_INDENT
    return wrapCharacters(charactersOf(runs), width - indent).map((line, index) => ({
      runs: runsOf(line),
      indent,
      width: widthOf(line),
      marker: index === 0 ? marker : null
    }))
  })
}
