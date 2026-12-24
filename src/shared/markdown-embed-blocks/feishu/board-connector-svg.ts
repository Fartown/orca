import type { FeishuBoardNode } from './board-node'
import {
  boardLineLength,
  boardLinePoint,
  readBoardLine,
  shortenBoardLine,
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

/** Feishu's line widths. Its export draws the lines and arrows of all of them 2 wide. */
const WIDTHS: Record<string, number> = { extra_narrow: 1, narrow: 2, medium: 4, bold: 6 }
const EXPORTED_WIDTH = 2
const CAPTION_SPACE = { x: 16, y: 8 }

export const usualBoardLineWidth = ({ style }: FeishuBoardNode): number =>
  WIDTHS[style?.border_width ?? ''] ?? EXPORTED_WIDTH

const boardArrowScale = (width: number): number =>
  width < EXPORTED_WIDTH ? 0.8 : width / EXPORTED_WIDTH

type ConnectorEnd = NonNullable<FeishuBoardNode['connector']>['start']

/** What Feishu leaves free of a line at one end, besides the length of the arrow there. */
function gapAt(end: ConnectorEnd, width: number): number {
  const arrow = end?.arrow_style ?? 'none'
  if (arrow === 'circle_arrow' || arrow === 'empty_circle_arrow') {
    return 0
  }
  // A plain end is round, and does not reach further than the point it goes to.
  const cap = arrow === 'none' ? width / 2 : 0
  return end?.attached_object ? (arrow === 'none' ? 2 : 3) + width / 2 : cap
}

function dashes(style: FeishuBoardNode['style'], width: number, exported: string | null) {
  if (style?.border_dasharrays) {
    return exported
  }
  if (style?.border_style === 'dash') {
    const dash = Math.max(4, width + 2)
    return `${dash} ${dash}`
  }
  return style?.border_style === 'dot' ? `${width} ${width + 2}` : null
}

type Caption = { markup: string; hole: string }

const CAPTION =
  /^<g transform="translate\([-\d.e]+, [-\d.e]+\) translate\(([-\d.e]+), [-\d.e]+\)([^"]*)">/
const LINE = /<tspan x="[^"]*" y="[^"]*">((?:<tspan[^>]*>[^<]*<\/tspan>)*)<\/tspan>/g

/** Words on a connector: the export centers a box of the largest allowed width, not of theirs. */
function restoreCaption(written: string, align: string | undefined, { x, y }: BoardPoint): Caption {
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
  const exportedHalf = -Number(opening[1])
  const left =
    align === 'center'
      ? -exportedHalf
      : align === 'right'
        ? width / 2 - exportedHalf * 2
        : -width / 2
  const move = `translate(${svgNumber(x)}, ${svgNumber(y)}) translate(${svgNumber(left)}, ${svgNumber(-height / 2)})`
  return {
    markup: `<g transform="${move}${opening[2]}">${written.slice(opening[0].length)}`,
    hole: ` M ${svgNumber(x - width / 2)} ${svgNumber(y - height / 2)} h ${svgNumber(width)} v ${svgNumber(height)} h ${svgNumber(-width)} Z`
  }
}

const markerOf = (line: string, name: string): string | null =>
  /url\(#([^)]+)\)/.exec(readSvgAttribute(line, name) ?? '')?.[1] ?? null

/** `reaches` says how long each arrow is; `scales` is told how much larger each one is drawn. */
export function restoreBoardConnector(
  group: BoardSvgGroup,
  node: FeishuBoardNode,
  clipId: string,
  reaches: ReadonlyMap<string, number>,
  scales: Map<string, number>
): string {
  const exported = /<path\b[^>]*\/>/.exec(group.content)
  const path = readBoardLine(readSvgAttribute(exported?.[0] ?? '', 'd') ?? '')
  if (!exported || !path) {
    return boardGroupMarkup(group)
  }
  // A width of one's own choosing is exported as it is, and only there.
  const exportedWidth = Number(readSvgAttribute(exported[0], 'stroke-width')) || EXPORTED_WIDTH
  const isUsual = exportedWidth === EXPORTED_WIDTH
  const width = isUsual ? usualBoardLineWidth(node) : exportedWidth
  const { start, end, caption_position: position = 0.5, captions } = node.connector ?? {}
  const scale = isUsual ? boardArrowScale(width) : 1
  const markers = ['marker-start', 'marker-end'].map((name) => markerOf(exported[0], name))
  const [before, after] = [start, end].map((lineEnd, index) => {
    const marker = markers[index]
    if (marker) {
      scales.set(marker, scale)
    }
    return gapAt(lineEnd, width) + (marker ? (reaches.get(marker) ?? 0) * scale : 0)
  })
  const drawn =
    boardLineLength(path) > before + after ? shortenBoardLine(path, before, after) : path
  // For words on it, a line goes a little way into its arrows.
  const [over, under] = markers.map((marker) => (marker ? scale : 0))
  const at = boardLinePoint(drawn, (boardLineLength(drawn) + over + under) * position - over)

  const written = group.content.slice(exported.index + exported[0].length)
  const parts = written.split(/(?=<g transform="translate\()/).map((part, index) => {
    const caption = captions?.data[index]
    return caption?.text?.trim()
      ? restoreCaption(part, caption.horizontal_align, at)
      : { markup: part, hole: '' }
  })
  const holes = parts.map(({ hole }) => hole).join('')
  const dash = dashes(node.style, width, readSvgAttribute(exported[0], 'stroke-dasharray'))
  let line = exported[0].replace(/\sstroke-(?:dasharray|linecap)="[^"]*"/g, '')
  line = writeSvgAttribute(line, 'stroke-width', String(width))
  line = writeSvgAttribute(line, 'd', writeBoardLine(drawn))
  line = dash
    ? writeSvgAttribute(line, 'stroke-dasharray', dash)
    : writeSvgAttribute(line, 'stroke-linecap', 'round')
  if (holes) {
    line = `<clipPath id="${clipId}"><path clip-rule="evenodd" d="M -99999 -99999 H 99999 V 99999 H -99999 Z${holes}"/></clipPath>${writeSvgAttribute(line, 'clip-path', `url(#${clipId})`)}`
  }
  const content =
    group.content.slice(0, exported.index) + line + parts.map(({ markup }) => markup).join('')
  return boardGroupMarkup({ ...group, content })
}

const MARKER = /(<marker\b[^>]*>)([\s\S]*?)<\/marker>/g

/** How long each arrow is. */
export function readBoardArrowReaches(svg: string): Map<string, number> {
  return new Map(
    [...svg.matchAll(MARKER)].map(([, tag]) => [
      readSvgAttribute(tag, 'id') ?? '',
      Math.abs(Number(readSvgAttribute(tag, 'refX')))
    ])
  )
}

/** Arrows grow with the line they end, and start where it stops; the export draws it to their tip. */
export function restoreBoardArrows(svg: string, scales: ReadonlyMap<string, number>): string {
  return svg.replace(MARKER, (written, tag: string, arrow: string) => {
    const scale = scales.get(readSvgAttribute(tag, 'id') ?? '')
    if (scale === undefined) {
      return written
    }
    const opening = writeSvgAttribute(tag, 'refX', '0')
    if (scale === 1) {
      return `${opening}${arrow}</marker>`
    }
    const width = scale < 1 ? 1 / scale : EXPORTED_WIDTH
    const drawn = arrow.replace(/stroke-width="[^"]*"/g, `stroke-width="${width}"`)
    return `${opening}<g transform="scale(${scale})">${drawn}</g></marker>`
  })
}
