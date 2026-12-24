import type { FeishuBoardNode } from './board-node'
import {
  boardLineLength,
  boardLinePoint,
  readBoardLine,
  trimBoardLine,
  writeBoardLine
} from './board-connector-path'
import {
  boardGroupMarkup,
  readSvgAttribute,
  svgNumber,
  unescapeXml,
  writeSvgAttribute,
  type BoardSvgGroup
} from './board-svg-markup'
import type { BoardPoint } from './board-svg-path'
import { BOARD_LINE_HEIGHT, boardTextWidth } from './board-text-measure'

/** Feishu's line widths. Its export draws every connector, and every arrow, 2 wide. */
const WIDTHS: Record<string, number> = { extra_narrow: 1, narrow: 2, medium: 4, bold: 6 }
const EXPORTED_WIDTH = 2
const CAPTION_SPACE = { x: 16, y: 8 }

export const boardArrowScale = (width: number): number =>
  width < EXPORTED_WIDTH ? 0.8 : width / EXPORTED_WIDTH

type ConnectorEnd = NonNullable<FeishuBoardNode['connector']>['start']

/** What Feishu leaves free between a connector and the shape it is attached to. */
function gapAt(end: ConnectorEnd, width: number): number {
  const arrow = end?.arrow_style ?? 'none'
  if (!end?.attached_object || arrow === 'circle_arrow' || arrow === 'empty_circle_arrow') {
    return 0
  }
  return (arrow === 'none' ? 2 : 3) + width / 2
}

/** Solid lines stop where an arrow starts; the export writes that as one long dash. */
function dashes(style: string | undefined, width: number, exported: string | null, length: number) {
  if (style === 'dash') {
    const dash = Math.max(4, width + 2)
    return `${dash} ${dash}`
  }
  if (style === 'dot') {
    return `${width} ${width + 2}`
  }
  const [, start, , end] = (exported ?? '').split(' ').map(Number)
  if (start === undefined || end === undefined) {
    return exported
  }
  const [before, after] = [start, end].map((part) => part * boardArrowScale(width))
  return ['0', before, Math.max(0, length - before - after), after]
    .map((part) => svgNumber(Number(part)))
    .join(' ')
}

type Caption = { markup: string; hole: string }

const CAPTION =
  /^<g transform="translate\(([-\d.e]+), ([-\d.e]+)\) translate\(([-\d.e]+), [-\d.e]+\)([^"]*)">/
const LINE = /<tspan x="[^"]*" y="[^"]*">((?:<tspan[^>]*>[^<]*<\/tspan>)*)<\/tspan>/g

/** Words on a connector: the export centers a box of the largest allowed width, not of theirs. */
function restoreCaption(
  written: string,
  align: string | undefined,
  at: BoardPoint | null
): Caption {
  const opening = CAPTION.exec(written)
  const text = /<text\b[^>]*>/.exec(written)?.[0]
  if (!opening || !text) {
    return { markup: written, hole: '' }
  }
  const fontSize = Number(readSvgAttribute(text, 'font-size'))
  const isBold = readSvgAttribute(text, 'font-weight') === 'bold'
  const widths = [...written.matchAll(LINE)].map(([, runs]) =>
    [...runs.matchAll(/<tspan([^>]*)>([^<]*)</g)].reduce(
      (total, [, style, run]) =>
        total + boardTextWidth(unescapeXml(run), isBold || style.includes('font-weight="bold"')),
      0
    )
  )
  const width = Math.max(0, ...widths) * fontSize + CAPTION_SPACE.x
  const height = widths.length * fontSize * BOARD_LINE_HEIGHT + CAPTION_SPACE.y
  const exportedHalf = -Number(opening[3])
  const left =
    align === 'center'
      ? -exportedHalf
      : align === 'right'
        ? width / 2 - exportedHalf * 2
        : -width / 2
  const { x, y } = at ?? { x: Number(opening[1]), y: Number(opening[2]) }
  const move = `translate(${svgNumber(x)}, ${svgNumber(y)}) translate(${svgNumber(left)}, ${svgNumber(-height / 2)})`
  return {
    markup: `<g transform="${move}${opening[4]}">${written.slice(opening[0].length)}`,
    hole: ` M ${svgNumber(x - width / 2)} ${svgNumber(y - height / 2)} h ${svgNumber(width)} v ${svgNumber(height)} h ${svgNumber(-width)} Z`
  }
}

const markerOf = (line: string, name: string): string | null =>
  /url\(#([^)]+)\)/.exec(readSvgAttribute(line, name) ?? '')?.[1] ?? null

/** `reaches` says how long each arrow is; `widths` is told how wide the line of each one is. */
export function restoreBoardConnector(
  group: BoardSvgGroup,
  node: FeishuBoardNode,
  clipId: string,
  reaches: ReadonlyMap<string, number>,
  widths: Map<string, number>
): string {
  const exported = /<path\b[^>]*\/>/.exec(group.content)
  const path = readBoardLine(readSvgAttribute(exported?.[0] ?? '', 'd') ?? '')
  if (!exported || !path) {
    return boardGroupMarkup(group)
  }
  const width = WIDTHS[node.style?.border_width ?? ''] ?? EXPORTED_WIDTH
  const { start, end, caption_position: position = 0.5, captions } = node.connector ?? {}
  const [before, after] = ['marker-start', 'marker-end'].map((name) => {
    const marker = markerOf(exported[0], name)
    if (marker) {
      widths.set(marker, width)
    }
    return marker ? Math.max(0, (reaches.get(marker) ?? 0) - 1) * boardArrowScale(width) : 0
  })
  const length = boardLineLength(path)
  const gaps = [gapAt(start, width), gapAt(end, width)]
  const isLong = length > gaps[0] + gaps[1] + before + after
  const drawn = isLong ? trimBoardLine(path, gaps[0], gaps[1]) : path
  const free = length - gaps[0] - gaps[1] - before - after
  const at = isLong ? boardLinePoint(path, gaps[0] + before + free * position) : null

  const written = group.content.slice(exported.index + exported[0].length)
  const parts = written.split(/(?=<g transform="translate\()/).map((part, index) => {
    const caption = captions?.data[index]
    return caption?.text?.trim()
      ? restoreCaption(part, caption.horizontal_align, at)
      : { markup: part, hole: '' }
  })
  const holes = parts.map(({ hole }) => hole).join('')
  let line = writeSvgAttribute(exported[0], 'stroke-width', String(width))
  line = writeSvgAttribute(line, 'd', writeBoardLine(drawn))
  const dash = dashes(
    node.style?.border_style,
    width,
    readSvgAttribute(line, 'stroke-dasharray'),
    boardLineLength(drawn)
  )
  line = dash ? writeSvgAttribute(line, 'stroke-dasharray', dash) : line
  if (holes) {
    line = `<clipPath id="${clipId}"><path clip-rule="evenodd" d="M -99999 -99999 H 99999 V 99999 H -99999 Z${holes}"/></clipPath>${writeSvgAttribute(line, 'clip-path', `url(#${clipId})`)}`
  }
  const content =
    group.content.slice(0, exported.index) + line + parts.map(({ markup }) => markup).join('')
  return boardGroupMarkup({ ...group, content })
}

const MARKER = /(<marker\b[^>]*>)([\s\S]*?)<\/marker>/g

/** How far each arrow reaches from where its line ends. */
export function readBoardArrowReaches(svg: string): Map<string, number> {
  return new Map(
    [...svg.matchAll(MARKER)].map(([, tag]) => [
      readSvgAttribute(tag, 'id') ?? '',
      Math.abs(Number(readSvgAttribute(tag, 'refX')))
    ])
  )
}

/** Arrows grow with the line they end. */
export function restoreBoardArrows(svg: string, widths: ReadonlyMap<string, number>): string {
  return svg.replace(MARKER, (written, tag: string, arrow: string) => {
    const width = widths.get(readSvgAttribute(tag, 'id') ?? '') ?? EXPORTED_WIDTH
    if (width === EXPORTED_WIDTH) {
      return written
    }
    const scale = boardArrowScale(width)
    const reach = Number(readSvgAttribute(tag, 'refX')) * scale
    const drawn = arrow.replace(/stroke-width="[^"]*"/g, `stroke-width="${width / scale}"`)
    return `${writeSvgAttribute(tag, 'refX', svgNumber(reach))}<g transform="scale(${scale})">${drawn}</g></marker>`
  })
}
