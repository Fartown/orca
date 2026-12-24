import type { FeishuBoardNode } from './board-node'
import { readSvgAttribute, svgNumber } from './board-svg-markup'
import { BOARD_BASELINE, BOARD_LINE_HEIGHT, BOARD_QUOTE_MARGIN } from './board-text-measure'

/**
 * How far from the top and from the bottom of a shape its text has to stay, where these differ or
 * the export has them wrong; below 1 as a share of its height.
 */
const MARGINS: Record<string, readonly [number, number]> = {
  bubble: [0.175, 0.15],
  cloud: [0.1667, 0.1083],
  component_shape2: [26, 8],
  condition_shape: [52, 8],
  cylinder: [32, 10],
  data_process: [38, 8],
  document_shape: [8, 18],
  flow_chart_cylinder: [50, 20],
  flow_chart_mq: [0.15, 0.175],
  manual_input: [0.2, 8],
  off_page_connector: [8, 30],
  pentagon: [0.2442, 0.093],
  predefined_process: [8, 8],
  rect_bubble: [6, 0.1523],
  right_triangle: [0.5875, 0.1],
  star: [0.34, 0.17],
  star2: [0.28, 0.36],
  star4: [0.3146, 0.236],
  triangle: [0.5, 0.1053]
}

const USUAL_MARGIN = 6

/** What text is in with its dots, the colors behind it and the bars beside quotations. */
export const BOARD_TEXT_GROUP = /<g>(?=(?:<[^>]*\/>)*<text\b)/
const TEXT = /<g>(?:<[^>]*\/>)*<text\b[\s\S]*?<\/text>(?:<[^>]*\/>)*<\/g>|<text\b[\s\S]*?<\/text>/
const LINE = /(<tspan x="[^"]*" y=")([^"]*)/g
const LINE_OR_DOT = /(<tspan x="[^"]*" y="|<ellipse\b[^>]*? cy=")([^"]*)/g
const BOX = /(<rect\b[^>]*? y=")([^"]*)("[^>]*? height="([^"]*))/g
const BAR = /(<path d="M \S+ )(\S+)( L \S+ )(\S+)( L \S+ )\2(?= Z")/g

/** What Feishu leaves free above and below quotations on screen; its export does not. */
export const boardQuoteRoom = (content: string): number =>
  [...(TEXT.exec(content)?.[0] ?? '').matchAll(BAR)].length * 2 * BOARD_QUOTE_MARGIN

/** Moves text down by `move`, and apart above and below its quotations. */
export function moveBoardText(content: string, move: number): string {
  return content.replace(TEXT, (text) => {
    const edges = [...text.matchAll(BAR)].flatMap(([, , from, , to]) => [Number(from), Number(to)])
    const place = (y: string, middle = Number(y)): string =>
      svgNumber(
        Number(y) + move + BOARD_QUOTE_MARGIN * edges.filter((edge) => edge < middle).length
      )
    return text
      .replace(LINE_OR_DOT, (_, start: string, y: string) => start + place(y))
      .replace(
        BOX,
        (_, start: string, y: string, rest: string, height: string) =>
          start + place(y, Number(y) + Number(height) / 2) + rest
      )
      .replace(
        BAR,
        (_, start: string, from: string, down: string, to: string, back: string): string => {
          const [top, bottom] = [from, to].map((y) => place(y, (Number(from) + Number(to)) / 2))
          return start + top + down + bottom + back + top
        }
      )
  })
}

const SHARE_ABOVE: Record<string, number> = { top: 0, bottom: 1 }

/** Leaves room beside quotations, which text that does not start at the top takes from above it. */
export function setBoardQuotesApart(content: string, align = 'mid'): string {
  const room = boardQuoteRoom(content)
  return room > 0 ? moveBoardText(content, -room * (SHARE_ABOVE[align] ?? 0.5)) : content
}

/**
 * Text too high for its shape starts at the top and is cut off at the bottom in Feishu, or not
 * drawn at all where the shape has no room for any. The export writes all of it, wherever it ends.
 */
export function restoreBoardTextPlace(
  content: string,
  node: FeishuBoardNode,
  clipId: string
): string {
  const text = /<text\b[^>]*>/.exec(content)
  const baselines = [...content.matchAll(LINE)].map(([, , y]) => Number(y))
  if (!text || baselines.length === 0) {
    return content
  }
  const fontSize = Number(readSvgAttribute(text[0], 'font-size'))
  const exported = baselines.length * fontSize * BOARD_LINE_HEIGHT
  const height = exported + boardQuoteRoom(content)
  const first = baselines[0] - fontSize * BOARD_BASELINE
  const type = node.composite_shape?.type ?? ''
  const align = node.text?.vertical_align
  const share = (margin: number): number => (margin < 1 ? margin * node.height : margin)
  const below = node.height - first - exported
  const isPlain = node.type === 'text_shape'
  // Text in the middle does not show how close to an edge it may come.
  const usual = isPlain ? 0 : USUAL_MARGIN
  const margin = Math.abs(first - below) < 0.1 ? usual : align === 'bottom' ? below : first
  // The rear end of a cube is as far from its top as the export starts to write.
  const margins = type === 'cube' ? [first, 6] : (MARGINS[type] ?? [margin, margin])
  const [top, bottom] = margins.map(share)
  const room = node.height - top - bottom
  if (height <= room + 0.1 || (isPlain && align !== 'mid')) {
    return setBoardQuotesApart(content, align)
  }
  if (!isPlain && room <= 0) {
    return content.replace(TEXT, '')
  }
  const moved = moveBoardText(content, (isPlain ? (node.height - height) / 2 : top) - first)
  if (isPlain) {
    return moved
  }
  const area = `<rect x="-99999" y="${svgNumber(top)}" width="199998" height="${svgNumber(room)}"/>`
  return moved.replace(TEXT, (all) => {
    const inside = all.startsWith('<g>') ? all.slice('<g>'.length) : `${all}</g>`
    return `<clipPath id="${clipId}">${area}</clipPath><g clip-path="url(#${clipId})">${inside}`
  })
}
