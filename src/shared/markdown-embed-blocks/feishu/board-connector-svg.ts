import type { FeishuBoardNode } from './board-node'
import {
  boardLinePlace,
  readBoardLine,
  shortenBoardLine,
  writeBoardLine,
  type BoardLine
} from './board-connector-path'
import {
  boardGroupMarkup,
  readSvgAttribute,
  svgNumber,
  unescapeXml,
  writeSvgAttribute,
  type BoardSvgGroup
} from './board-svg-markup'
import { boardQuoteRoom, moveBoardText } from './board-text-area'
import { BOARD_LINE_HEIGHT, boardTextWidth } from './board-text-measure'

/** Feishu's line widths. Its export draws the lines and arrows of all of them 2 wide. */
const WIDTHS: Record<string, number> = { extra_narrow: 1, narrow: 2, medium: 4, bold: 6 }
const EXPORTED_WIDTH = 2
const CAPTION_SPACE = { x: 16, y: 8 }

export const usualBoardLineWidth = ({ style }: FeishuBoardNode): number =>
  WIDTHS[style?.border_width ?? ''] ?? EXPORTED_WIDTH

/** The name of the one of Feishu's widths that comes closest. */
export const nearestBoardLineWidth = (width: number): string =>
  Object.entries(WIDTHS).reduce((best, next) =>
    Math.abs(next[1] - width) < Math.abs(best[1] - width) ? next : best
  )[0]

/** How large each arrow is at the end of the thinnest line; the others grow with theirs. */
const THIN_ARROWS: Record<string, number> = {
  line_arrow: 0.81,
  triangle_arrow: 0.678,
  empty_triangle_arrow: 0.69,
  circle_arrow: 0.885,
  empty_circle_arrow: 0.885,
  diamond_arrow: 0.633,
  empty_diamond_arrow: 0.65
}

const arrowScale = (arrow: string, width: number): number =>
  width < EXPORTED_WIDTH ? (THIN_ARROWS[arrow] ?? 0.7) : width / EXPORTED_WIDTH

type ConnectorEnd = NonNullable<FeishuBoardNode['connector']>['start']

/** What Feishu leaves free of a line at one end, besides the length of the arrow there. */
function gapAt(end: ConnectorEnd, width: number): number {
  const arrow = end?.arrow_style ?? 'none'
  if (arrow === 'circle_arrow' || arrow === 'empty_circle_arrow') {
    return 0
  }
  // A plain end is round, and does not reach further than the point it goes to.
  return (end?.attached_object ? 3 : 0) + (arrow === 'none' ? width / 2 : 0)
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

const NUMBER = '(-?[\\d.]+(?:e-?\\d+)?)'
const CAPTION = new RegExp(
  `^<g transform="translate\\([^)]*\\)(?: rotate\\(${NUMBER}\\))?(?: translate\\(0, ${NUMBER}\\))? translate\\(${NUMBER}, ${NUMBER}\\)([^"]*)">`
)
const LINE = /<tspan x="[^"]*" y="[^"]*">((?:<tspan[^>]*>[^<]*<\/tspan>)*)<\/tspan>/g

/** The way the line goes at the words, read from left to right as the export does. */
function angleOf({ from, to }: ReturnType<typeof boardLinePlace>, exported: number): number {
  const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI
  return angle - Math.round((angle - exported) / 180) * 180
}

/** Words on a connector: the export centers a box of the largest allowed width, not of theirs. */
function restoreCaption(
  written: string,
  align: string | undefined,
  line: BoardLine,
  share: number
): Caption {
  const opening = CAPTION.exec(written)
  const text = /<text\b[^>]*>/.exec(written)?.[0]
  if (!opening || !text) {
    return { markup: written, hole: '' }
  }
  const [all, rotated, below, exportedLeft, , rest] = opening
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
  const height =
    widths.length * fontSize * BOARD_LINE_HEIGHT + CAPTION_SPACE.y + boardQuoteRoom(written)
  const exportedHalf = -Number(exportedLeft)
  const left =
    align === 'center'
      ? -exportedHalf
      : align === 'right'
        ? width / 2 - exportedHalf * 2
        : -width / 2
  const place = boardLinePlace(line, share)
  const { x, y } = place.at
  // Words that stand beside the line turn with it, those on it stay level.
  const beside = Number(below ?? 0)
  const angle = below === undefined ? 0 : angleOf(place, Number(rotated ?? 0))
  const [cosine, sine] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]
  const corners = [
    [-width / 2, beside - height / 2],
    [width / 2, beside - height / 2],
    [width / 2, beside + height / 2],
    [-width / 2, beside + height / 2]
  ].map(
    ([across, down]) =>
      `${svgNumber(x + across * cosine - down * sine)} ${svgNumber(y + across * sine + down * cosine)}`
  )
  const turned =
    below === undefined ? '' : ` rotate(${svgNumber(angle)}) translate(0, ${svgNumber(beside)})`
  const move = `translate(${svgNumber(x)}, ${svgNumber(y)})${turned} translate(${svgNumber(left)}, ${svgNumber(-height / 2)})`
  return {
    markup: `<g transform="${move}${rest}">${moveBoardText(written.slice(all.length), 0)}`,
    hole: ` M ${corners.join(' L ')} Z`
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
  const [before, after] = [start, end].map((lineEnd, index) => {
    const marker = markerOf(exported[0], index ? 'marker-end' : 'marker-start')
    if (!marker) {
      return gapAt(lineEnd, width)
    }
    const scale = isUsual ? arrowScale(lineEnd?.arrow_style ?? '', width) : 1
    scales.set(marker, scale)
    return gapAt(lineEnd, width) + (reaches.get(marker) ?? 0) * scale
  })
  const drawn = shortenBoardLine(path, before, after) ?? path

  const written = group.content.slice(exported.index + exported[0].length)
  const parts = written.split(/(?=<g transform="translate\()/).map((part, index) => {
    const caption = captions?.data[index]
    return caption?.text?.trim()
      ? restoreCaption(part, caption.horizontal_align, drawn, position)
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

/** How long each arrow is. A picture on the board may use the same name again further down. */
export function readBoardArrowReaches(svg: string): Map<string, number> {
  return new Map(
    [...svg.matchAll(MARKER)]
      .toReversed()
      .map(([, tag]) => [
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
