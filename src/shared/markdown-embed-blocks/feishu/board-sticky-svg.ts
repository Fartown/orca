import type { FeishuBoardNode } from './board-node'
import { layoutBoardSticky } from './board-sticky-layout'
import {
  boardGroupMarkup,
  escapeXml,
  readSvgAttribute,
  svgNumber,
  type BoardSvgGroup
} from './board-svg-markup'
import { BOARD_ASCENT, BOARD_LINE_HEIGHT, boardTextWidth } from './board-text-measure'
import { readBoardParagraphs, type BoardTextRun } from './board-text-runs'
import type { BoardTextLine } from './board-text-wrap'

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

function runMarkup(run: BoardTextRun, position: string): string {
  const lines = [run.underline ? 'underline' : '', run.lineThrough ? 'line-through' : '']
    .filter(Boolean)
    .join(' ')
  const written = [
    position,
    `fill="${escapeXml(run.color)}"`,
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
  const { fontSize, lines, padding, top } = layoutBoardSticky({
    width: node.width,
    height: node.height,
    paragraphs: readBoardParagraphs(text),
    hasAuthor: node.sticky_note?.show_author_info === true,
    verticalAlign: text.vertical_align
  })
  const share = SHARE_BEFORE[text.horizontal_align ?? ''] ?? 0
  const lineHeight = fontSize * BOARD_LINE_HEIGHT
  const backgrounds: string[] = []
  const written = lines.map((line: BoardTextLine, index): string => {
    const indent = padding + line.indent * fontSize
    const width = line.width * fontSize
    let x = indent + (node.width - padding - indent - width) * share
    const y = top + index * lineHeight + fontSize * BOARD_ASCENT
    const background = line.runs.find((run) => run.background)?.background
    if (background) {
      backgrounds.push(
        `<rect x="${svgNumber(x)}" y="${svgNumber(top + index * lineHeight)}" width="${svgNumber(width)}" height="${svgNumber(lineHeight)}" fill="${escapeXml(background)}"/>`
      )
    }
    const at = `y="${svgNumber(y)}"`
    const marker = line.marker
      ? `<tspan x="${svgNumber(indent - fontSize * 0.35)}" ${at} text-anchor="end">${line.marker}</tspan>`
      : ''
    const runs = line.runs.map((run, order) => {
      const position = `x="${svgNumber(x)}"`
      x += boardTextWidth(run.text, run.bold) * fontSize
      return runMarkup(run, order === 0 ? `${position} ${at}` : position)
    })
    return marker + runs.join('')
  })
  const font = `font-size="${svgNumber(fontSize)}" font-family="Noto Sans SC" fill="#1f2329" text-anchor="start" xml:space="preserve"`
  const content = `${paper}${backgrounds.join('')}<text ${font}>${written.join('')}</text>`
  const transform = readSvgAttribute(group.opening, 'transform') ?? ''
  return shadowMarkup(node, transform) + boardGroupMarkup({ ...group, content })
}
