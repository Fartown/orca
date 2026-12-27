import type { FeishuBoardNode } from './board-node'
import { readSvgAttribute, svgNumber, unescapeXml, writeSvgAttribute } from './board-svg-markup'
import { BOARD_BASELINE, BOARD_LINE_HEIGHT, boardTextWidth } from './board-text-measure'

/** What the export leaves free around the nodes of a board. */
const MARGIN = 20

const TAG = /<(\/?)(svg|g|text)\b[^>]*>/g
const RUN = /(<tspan\b[^>]*>)([^<]*)/g
const STEP = /(translate|rotate|scale)\(([^)]*)\)/g
const SHARE_BEFORE: Record<string, number> = { middle: 0.5, end: 1 }

/** The six numbers of an SVG `matrix()`. */
type Matrix = readonly [number, number, number, number, number, number]
type Point = { x: number; y: number }
type Box = Point & { width: number; height: number }

function transformed(matrix: Matrix, transform: string): Matrix {
  let [a, b, c, d, e, f] = matrix
  for (const [, step, values] of transform.matchAll(STEP)) {
    const [x, y = step === 'scale' ? x : 0] = values
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    if (step === 'translate') {
      ;[e, f] = [a * x + c * y + e, b * x + d * y + f]
    } else if (step === 'scale') {
      ;[a, b, c, d] = [a * x, b * x, c * y, d * y]
    } else {
      const [cosine, sine] = [Math.cos((x * Math.PI) / 180), Math.sin((x * Math.PI) / 180)]
      ;[a, b, c, d] = [
        a * cosine + c * sine,
        b * cosine + d * sine,
        c * cosine - a * sine,
        d * cosine - b * sine
      ]
    }
  }
  return [a, b, c, d, e, f]
}

const cornersOf = ([a, b, c, d, e, f]: Matrix, { x, y, width, height }: Box): Point[] =>
  [x, x + width].flatMap((across) =>
    [y, y + height].map((down) => ({
      x: a * across + c * down + e,
      y: b * across + d * down + f
    }))
  )

/** Around the words in every line of a text. */
function wordBoxes(tag: string, content: string): Box[] {
  const boxes: Box[] = []
  let [x, y] = [0, 0]
  for (const [, run, words] of content.matchAll(RUN)) {
    const read = (name: string): string | null =>
      readSvgAttribute(run, name) ?? readSvgAttribute(tag, name)
    x = Number(readSvgAttribute(run, 'x') ?? x)
    y = Number(readSvgAttribute(run, 'y') ?? y)
    const fontSize = Number(read('font-size'))
    const isBold = read('font-weight') === 'bold'
    const width = boardTextWidth(unescapeXml(words).trimEnd(), isBold) * fontSize
    if (width > 0) {
      const left = x - width * (SHARE_BEFORE[read('text-anchor') ?? ''] ?? 0)
      const top = y - BOARD_BASELINE * fontSize
      boxes.push({ x: left, y: top, width, height: BOARD_LINE_HEIGHT * fontSize })
      x += width
    }
  }
  return boxes
}

/** Where the nodes of a board are, and the words on it. */
function cornersOn(svg: string, nodes: ReadonlyMap<string, FeishuBoardNode>): Point[] {
  const corners: Point[] = []
  const groups: (Matrix | null)[] = []
  for (const { 0: tag, 1: closes, 2: name, index } of svg.matchAll(TAG)) {
    const around = groups.at(-1)
    if (name === 'text') {
      if (around && !closes) {
        const start = index + tag.length
        const boxes = wordBoxes(tag, svg.slice(start, svg.indexOf('</text>', start)))
        corners.push(...boxes.flatMap((box) => cornersOf(around, box)))
      }
    } else if (closes) {
      groups.pop()
    } else if (groups.length === 0) {
      groups.push([1, 0, 0, 1, 0, 0])
    } else if (!tag.endsWith('/>')) {
      // What is cut off, or inside a picture, reaches no further than that.
      const isCut = name === 'svg' || tag.includes(' clip-path="')
      const transform = readSvgAttribute(tag, 'transform') ?? ''
      const matrix = around && !isCut ? transformed(around, transform) : null
      const node = nodes.get(readSvgAttribute(tag, 'id') ?? '')
      if (matrix && node) {
        corners.push(...cornersOf(matrix, { x: 0, y: 0, width: node.width, height: node.height }))
      }
      groups.push(matrix)
    }
  }
  return corners
}

// Feishu's export cuts off words that reach out of their node, and turned nodes. Its screen doesn't.
export function widenBoardCanvas(svg: string, nodes: ReadonlyMap<string, FeishuBoardNode>): string {
  return svg.replace(/<svg\b[^>]*>/, (root) => {
    const [x, y, width, height] = (readSvgAttribute(root, 'viewBox') ?? '').split(' ').map(Number)
    const edges = { left: x, top: y, right: x + width, bottom: y + height }
    const outside = cornersOn(svg, nodes).filter(
      (at) => at.x < edges.left || at.y < edges.top || at.x > edges.right || at.y > edges.bottom
    )
    if (outside.length === 0) {
      return root
    }
    let { left, top, right, bottom } = edges
    for (const at of outside) {
      left = at.x < edges.left ? Math.min(left, at.x - MARGIN) : left
      top = at.y < edges.top ? Math.min(top, at.y - MARGIN) : top
      right = at.x > edges.right ? Math.max(right, at.x + MARGIN) : right
      bottom = at.y > edges.bottom ? Math.max(bottom, at.y + MARGIN) : bottom
    }
    const size = [right - left, bottom - top]
    return [
      ['viewBox', [left, top, ...size].map(svgNumber).join(' ')],
      ['width', String(Math.ceil(size[0]))],
      ['height', String(Math.ceil(size[1]))]
    ].reduce((tag, [name, value]) => writeSvgAttribute(tag, name, value), root)
  })
}
