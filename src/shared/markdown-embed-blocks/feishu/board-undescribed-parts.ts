import { readBoardLine } from './board-connector-path'
import { usualBoardLineWidth } from './board-connector-svg'
import type { FeishuBoardNode } from './board-node'
import { readSvgAttribute, rewriteBoardGroups, svgNumber } from './board-svg-markup'

type Box = { x: number; y: number; width: number; height: number }

export type BoardDrawing = Box & { code: string }

/** How far a line reaches to each side, in widths of it; Feishu's arrows are 6.5 wide at most. */
const REACH = { plain: 0.5, arrow: 3.25 }

/** Around the line as it is drawn, and around its own ends, where the tips of its arrows are. */
function lineBox(path: string, width: number, node: FeishuBoardNode): Box | null {
  const line = readBoardLine(readSvgAttribute(path, 'd') ?? '')
  if (!line) {
    return null
  }
  const room = width * (path.includes(' marker-') ? REACH.arrow : REACH.plain)
  const points = line.flatMap((segment) => segment.points)
  const [across, down] = [
    [0, node.width, ...points.map(({ x }) => x)],
    [0, node.height, ...points.map(({ y }) => y)]
  ].map((places) => {
    const from = Math.min(...places) - room
    return { from, size: Math.max(...places) + room - from }
  })
  return { x: across.from, y: down.from, width: across.size, height: down.size }
}

/** Between shapes Feishu bends a curve by itself; how a loose one bends, its nodes do not say. */
const isLooseCurve = ({ connector }: FeishuBoardNode): boolean =>
  connector?.shape === 'curve' &&
  !connector.start?.attached_object &&
  !connector.end?.attached_object

/**
 * The lines and shapes of a board that would not look the same made from their nodes alone, drawn
 * as in its picture, by the id of the node. Nodes know only Feishu's four usual widths.
 */
export function drawUndescribedBoardParts(
  svg: string,
  nodes: readonly FeishuBoardNode[]
): Map<string, BoardDrawing> {
  const known = new Map(nodes.map((node) => [node.id, node]))
  const drawings = new Map<string, BoardDrawing>()
  rewriteBoardGroups(svg, ({ id, content }) => {
    const node = known.get(id)
    const outline = /<(?:path|rect|ellipse)\b[^>]*\/>/.exec(content)?.[0] ?? ''
    const width = Number(readSvgAttribute(outline, 'stroke-width'))
    if (!node || !width || (width === usualBoardLineWidth(node) && !isLooseCurve(node))) {
      return ''
    }
    const isShape = node.type === 'composite_shape' && !node.text?.text
    const box = node.connector
      ? lineBox(outline, width, node)
      : isShape && { x: 0, y: 0, width: node.width, height: node.height }
    if (!box) {
      return ''
    }
    const markers = Array.from(outline.matchAll(/url\(#([^)]+)\)/g), ([, name]) => {
      const start = svg.indexOf(`<marker id="${name}"`)
      return start === -1 ? '' : svg.slice(start, svg.indexOf('</marker>', start) + 9)
    })
    const [x, y, across, down] = [box.x, box.y, box.width, box.height].map(svgNumber)
    drawings.set(id, {
      ...box,
      x: node.x + box.x,
      y: node.y + box.y,
      code: `<svg xmlns="http://www.w3.org/2000/svg" width="${across}" height="${down}" viewBox="${x} ${y} ${across} ${down}">${markers.join('')}${content}</svg>`
    })
    return ''
  })
  return drawings
}
