import type { FeishuBoardNode } from './board-node'
import { readSvgAttribute, svgNumber, writeSvgAttribute } from './board-svg-markup'
import { BOARD_BASELINE, BOARD_LINE_HEIGHT } from './board-text-measure'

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

const LINE = /(<tspan x="[^"]*" y=")([-\d.]+)"/g

/** What the text of a list is in, with its dots. */
export const BOARD_LIST_GROUP = /<g>(?=(?:<[^>]*\/>)+<text\b)/

/**
 * Text too high for its shape starts at the top and is cut off at the bottom in Feishu, or not
 * drawn at all where the shape has no room for any. The export writes all of it, wherever it ends.
 */
export function restoreBoardOverflow(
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
  const height = baselines.length * fontSize * BOARD_LINE_HEIGHT
  const first = baselines[0] - fontSize * BOARD_BASELINE
  const type = node.composite_shape?.type ?? ''
  const share = (margin: number): number => (margin < 1 ? margin * node.height : margin)
  const exported = node.text?.vertical_align === 'bottom' ? node.height - first - height : first
  // The rear end of a cube is as far from its top as the export starts to write.
  const [above, below] = (
    type === 'cube' ? [first, 6] : (MARGINS[type] ?? [exported, exported])
  ).map(share)
  const isPlain = node.type === 'text_shape'
  const room = node.height - above - below
  if (height <= room + 0.1 || (isPlain && node.text?.vertical_align !== 'mid')) {
    return content
  }
  if (!isPlain && room <= 0) {
    return content.replace(/<text\b[\s\S]*<\/text>/, '')
  }
  const move = (isPlain ? (node.height - height) / 2 : above) - first
  const isList = BOARD_LIST_GROUP.test(content)
  const list = `<g transform="translate(0, ${svgNumber(move)})">`
  const moved = isList
    ? content.replace(BOARD_LIST_GROUP, list)
    : content.replace(
        LINE,
        (_, start: string, y: string) => `${start}${svgNumber(Number(y) + move)}"`
      )
  if (isPlain) {
    return moved
  }
  const top = isList ? above - move : above
  const clip = `<clipPath id="${clipId}"><rect x="-99999" y="${svgNumber(top)}" width="199998" height="${svgNumber(room)}"/></clipPath>`
  const cut = isList ? list : text[0]
  return moved.replace(cut, () => clip + writeSvgAttribute(cut, 'clip-path', `url(#${clipId})`))
}
