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
  /** What stands before the first line of a list item. */
  marker: string | null
  indent: number
}

const NUMBERED = 1
const BULLETED = 2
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
  const plain = text.text ?? ''
  const numbers: number[] = []
  const paragraphs = (text.rich_text?.paragraphs ?? []).map((paragraph): BoardParagraph => {
    const indent = paragraph.indent ?? 0
    const numbered = paragraph.paragraph_type === NUMBERED
    numbers.length = numbered ? indent + 1 : indent
    numbers[indent] = numbered ? (numbers[indent] ?? (paragraph.list_begin_index || 1) - 1) + 1 : 0
    return {
      runs: paragraph.elements.flatMap(({ text_element, link_element }) => {
        const part = link_element ?? text_element
        const style = readStyle(part?.text_style, base)
        const href = link_element?.herf ?? null
        return part?.text
          ? [{ ...style, text: part.text, href, color: href ? LINK_COLOR : style.color }]
          : []
      }),
      marker: numbered ? `${numbers[indent]}.` : paragraph.paragraph_type === BULLETED ? '•' : null,
      indent
    }
  })
  // Mentions and formulas are only in the plain text.
  const complete =
    paragraphs.map(({ runs }) => runs.map((run) => run.text).join('')).join('\n') === plain
  return paragraphs.length > 0 && complete
    ? paragraphs
    : plain.split(/\r?\n/).map((line) => ({
        runs: line ? [{ ...base, text: line, href: null }] : [],
        marker: null,
        indent: 0
      }))
}
