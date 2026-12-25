import type { FeishuBoardText } from './board-node'

export type BoardTextRun = {
  text: string
  bold: boolean
  italic: boolean
  underline: boolean
  lineThrough: boolean
  color: string
  background: string | null
  href: string | null
}

export type BoardParagraph = {
  runs: BoardTextRun[]
  list: BoardListItem | null
  isQuote: boolean
}

export type BoardListItem = {
  level: number
  /** Null for one with a dot. */
  number: string | null
}

const BULLETED = 1
const NUMBERED = 2
const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix']

/** 1, 2 on the first level, a, b on the next and i, ii on the one after, then from the start. */
const listNumber = (count: number, level: number): string =>
  [
    String(count),
    String.fromCharCode(97 + ((count - 1) % 26)),
    'x'.repeat(count / 10) + ROMAN[count % 10]
  ][level % 3]
const LINK_COLOR = '#3370ff'

type Style = Omit<BoardTextRun, 'text' | 'href'>
type WrittenStyle = {
  font_weight?: string
  italic?: boolean
  underline?: boolean
  line_through?: boolean
  text_color?: string
  text_background_color?: string
}

const readStyle = (written: WrittenStyle | undefined, base: Style): Style => ({
  bold: written?.font_weight === undefined ? base.bold : written.font_weight === 'bold',
  italic: written?.italic ?? base.italic,
  underline: written?.underline ?? base.underline,
  lineThrough: written?.line_through ?? base.lineThrough,
  color: written?.text_color ?? base.color,
  background: written?.text_background_color ?? base.background
})

const PLAIN: Style = {
  bold: false,
  italic: false,
  underline: false,
  lineThrough: false,
  color: '#1f2329',
  background: null
}

/** The text of a node by paragraph, each part of a paragraph with how it is written. */
export function readBoardParagraphs(text: FeishuBoardText): BoardParagraph[] {
  const base = readStyle(text, PLAIN)
  const plain = text.text
  const numbers: number[] = []
  const paragraphs = (text.rich_text?.paragraphs ?? []).map((paragraph): BoardParagraph => {
    const level = paragraph.indent ?? 0
    const isNumbered = paragraph.paragraph_type === NUMBERED
    const count = (numbers[level] ?? paragraph.list_begin_index ?? 0) + 1
    numbers.length = level
    if (isNumbered) {
      numbers[level] = count
    }
    const isItem = isNumbered || paragraph.paragraph_type === BULLETED
    return {
      runs: paragraph.elements.flatMap(({ text_element, link_element }) => {
        const part = link_element ?? text_element
        const style = readStyle(part?.text_style, base)
        const href = link_element?.herf ?? null
        return part?.text
          ? [{ ...style, text: part.text, href, color: href ? LINK_COLOR : style.color }]
          : []
      }),
      list: isItem ? { level, number: isNumbered ? listNumber(count, level) : null } : null,
      isQuote: paragraph.quote === true
    }
  })
  // Mentions and formulas are only in the plain text, where there is one.
  const complete =
    !plain ||
    paragraphs.map(({ runs }) => runs.map((run) => run.text).join('')).join('\n') === plain
  return paragraphs.length > 0 && complete
    ? paragraphs
    : (plain ?? '').split(/\r?\n/).map((line) => ({
        runs: line ? [{ ...base, text: line, href: null }] : [],
        list: null,
        isQuote: false
      }))
}
