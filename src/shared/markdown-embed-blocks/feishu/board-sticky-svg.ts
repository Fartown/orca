import type { FeishuBoardNode } from './board-node'
import { layoutBoardSticky, type BoardStickyLine } from './board-sticky-layout'
import {
  boardGroupMarkup,
  escapeXml,
  readSvgAttribute,
  svgNumber,
  type BoardSvgGroup
} from './board-svg-markup'
import { BOARD_BASELINE, BOARD_LINE_HEIGHT, boardTextWidth } from './board-text-measure'
import { readBoardParagraphs, type BoardListItem, type BoardTextRun } from './board-text-runs'

const SHADOW = 'feishu-note-shadow'
/** How dark the shadow under a note still is, by how far it has faded. */
const FADE = [
  [0, 0.145],
  [0.11, 0.133],
  [0.22, 0.11],
  [0.33, 0.082],
  [0.44, 0.059],
  [0.56, 0.039],
  [0.67, 0.02],
  [0.89, 0.008],
  [1, 0]
]

const stops = FADE.map(
  ([offset, opacity]) => `<stop offset="${offset}" stop-opacity="${opacity}"/>`
).join('')

/** Gradients instead of a blur: a board can have hundreds of notes, and is zoomed all the time. */
export const BOARD_STICKY_DEFINITIONS =
  `<linearGradient id="${SHADOW}" x1="0" y1="0" x2="0" y2="1">${stops}</linearGradient>` +
  `<radialGradient id="${SHADOW}-left" cx="1" cy="0" r="1">${stops}</radialGradient>` +
  `<radialGradient id="${SHADOW}-right" cx="0" cy="0" r="1">${stops}</radialGradient>`

function shadowMarkup(node: FeishuBoardNode, transform: string): string {
  const { width, height } = node
  // It grows with the note, as if a taller one stood further off the board.
  const scale = Math.max(1, height / 100)
  const length = 18 * scale
  const corner = Math.min(14 * scale, width / 2)
  const part = (x: number, partWidth: number, fill: string): string =>
    `<rect x="${svgNumber(x)}" y="${svgNumber(height)}" width="${svgNumber(partWidth)}" height="${svgNumber(length)}" fill="url(#${fill})"/>`
  return `<g transform="${escapeXml(transform)}" pointer-events="none">${part(corner, width - corner * 2, SHADOW)}${part(corner - length, length, `${SHADOW}-left`)}${part(width - corner, length, `${SHADOW}-right`)}</g>`
}

/** What stands before a list item, by where its text starts and stands. */
function markerMarkup(
  { level, number }: BoardListItem,
  place: { x: number; y: number; fontSize: number; color: string }
): { text: string; drawing: string } {
  const { x, y, fontSize, color } = place
  if (number !== null) {
    const written = `${number}. `
    const start = x - (boardTextWidth(written, false) + 1 / 18) * fontSize
    const text = `<tspan x="${svgNumber(start)}" y="${svgNumber(y)}">${written}</tspan>`
    return { text, drawing: '' }
  }
  const radius = fontSize / 6
  const middle = [x - fontSize * 0.84355, y - fontSize * 0.4525]
  const [left, top] = middle.map((at) => svgNumber(at - radius))
  const circle = `<circle cx="${svgNumber(middle[0])}" cy="${svgNumber(middle[1])}" r="${svgNumber(radius)}"`
  const side = svgNumber(radius * 2)
  const drawing = [
    `${circle} fill="${color}"/>`,
    `${circle} fill="none" stroke="${color}" stroke-width="1"/>`,
    `<rect x="${left}" y="${top}" width="${side}" height="${side}" fill="${color}"/>`
  ][level % 3]
  return { text: '', drawing }
}

function runMarkup(run: BoardTextRun, position: string, isQuote: boolean): string {
  const lines = [run.underline ? 'underline' : '', run.lineThrough ? 'line-through' : '']
    .filter(Boolean)
    .join(' ')
  const written = [
    position,
    `fill="${escapeXml(run.color)}"`,
    isQuote ? 'fill-opacity="0.5"' : '',
    run.bold ? 'font-weight="bold"' : '',
    run.italic ? 'font-style="italic"' : '',
    lines ? `text-decoration="${lines}"` : ''
  ]
    .filter(Boolean)
    .join(' ')
  const markup = `<tspan ${written}>${escapeXml(run.text)}</tspan>`
  return run.href ? `<a href="${escapeXml(run.href)}">${markup}</a>` : markup
}

const SHARE_BEFORE: Record<string, number> = { center: 0.5, right: 1 }

/** The text of a note as Feishu shows it; its export writes it small and in lines of another size. */
export function restoreBoardSticky(group: BoardSvgGroup, node: FeishuBoardNode): string {
  const paper = /<rect\b[^>]*\/>/.exec(group.content)?.[0]
  if (!paper) {
    return boardGroupMarkup(group)
  }
  const text = node.text ?? {}
  const paragraphs = readBoardParagraphs(text)
  if (
    paragraphs.every(({ runs }) => runs.length === 0) &&
    /<tspan\b[^>]*>[^<]/.test(group.content)
  ) {
    // The node does not say what stands on it.
    return boardGroupMarkup(group)
  }
  const { fontSize, lines, padding } = layoutBoardSticky({
    width: node.width,
    height: node.height,
    paragraphs,
    hasAuthor: node.sticky_note?.show_author_info === true,
    verticalAlign: text.vertical_align
  })
  const share = SHARE_BEFORE[text.horizontal_align ?? ''] ?? 0
  const lineHeight = fontSize * BOARD_LINE_HEIGHT
  const color = escapeXml(text.text_color ?? '#1f2329')
  const backgrounds: string[] = []
  const markers: string[] = []
  const written = lines.map((line: BoardStickyLine): string => {
    const { width, top, item, isQuote } = line
    const indent = padding + line.indent
    let x = indent + (node.width - padding - indent - width) * share
    const y = top + fontSize * BOARD_BASELINE
    const background = line.runs.find((run) => run.background)?.background
    if (background) {
      backgrounds.push(
        `<rect x="${svgNumber(x)}" y="${svgNumber(top)}" width="${svgNumber(width)}" height="${svgNumber(lineHeight)}" fill="${escapeXml(background)}"/>`
      )
    }
    const at = `y="${svgNumber(y)}"`
    const marker = item && markerMarkup(item, { x, y, fontSize, color })
    markers.push(marker?.drawing ?? '')
    const runs = line.runs.map((run, order) => {
      const position = `x="${svgNumber(x)}"`
      x += boardTextWidth(run.text, run.bold) * fontSize
      return runMarkup(run, order === 0 ? `${position} ${at}` : position, isQuote)
    })
    return (marker?.text ?? '') + runs.join('')
  })
  const bars = lines
    .filter(({ isQuote }) => isQuote)
    .map(({ top }) => `M ${svgNumber(padding + 1)} ${svgNumber(top)} v ${svgNumber(lineHeight)}`)
  if (bars.length > 0) {
    markers.push(
      `<path fill="none" stroke="#8f959e" stroke-width="2" stroke-linecap="round" d="${bars.join(' ')}"/>`
    )
  }
  const font = `font-size="${svgNumber(fontSize)}" font-family="Noto Sans SC" fill="${color}" text-anchor="start" xml:space="preserve"`
  const content = `${paper}${backgrounds.join('')}<text ${font}>${written.join('')}</text>${markers.join('')}`
  const transform = readSvgAttribute(group.opening, 'transform') ?? ''
  return shadowMarkup(node, transform) + boardGroupMarkup({ ...group, content })
}
