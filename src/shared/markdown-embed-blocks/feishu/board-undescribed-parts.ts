import { lengthenBoardLine, readBoardLine, writeBoardLine } from './board-connector-path'
import { usualBoardLineWidth } from './board-connector-svg'
import type { FeishuBoardNode } from './board-node'
import {
  boardGroupMarkup,
  readSvgAttribute,
  rewriteBoardGroups,
  scaleBoardShadows,
  svgNumber,
  writeSvgAttribute,
  type BoardSvgGroup
} from './board-svg-markup'

type Box = { x: number; y: number; width: number; height: number }

export type BoardPicture = Box & { code: string }

/** What the nodes of a board do not say: they know only four widths, and not how a curve bends. */
export type UndescribedBoardParts = {
  /** Feishu makes lines and shapes again of the parts with these ids, given this drawing of them. */
  drawing: string
  drawn: Set<string>
  /** The others only look the same as a picture, by the id of the node it stands for. */
  pictures: Map<string, BoardPicture>
  /** How wide the line around the rest is, whose nodes have to be given a usual width. */
  widths: Map<string, number>
}

/** Feishu does not know the other arrows again in a drawing. */
const KNOWN_ARROWS = /^(?:none|(?:line|(?:empty_)?(?:triangle|circle|diamond))_arrow)$/
/** How far a line reaches to each side, in widths of it; Feishu's arrows are 6.5 wide at most. */
const REACH = { plain: 0.5, arrow: 3.25 }
const ROUND_RECT_RADIUS = 6

/** Around the line as it is drawn, and around its own ends, where the tips of its arrows are. */
function lineBox(path: string, width: number, node: FeishuBoardNode): Box | null {
  const line = readBoardLine(readSvgAttribute(path, 'd') ?? '')
  if (!line) {
    return null
  }
  const room = width * (path.includes(' marker-') ? REACH.arrow : REACH.plain)
  const { points } = line
  const [across, down] = [
    [0, node.width, ...points.map(({ x }) => x)],
    [0, node.height, ...points.map(({ y }) => y)]
  ].map((places) => {
    const from = Math.min(...places) - room
    return { from, size: Math.max(...places) + room - from }
  })
  return { x: across.from, y: down.from, width: across.size, height: down.size }
}

/** Everything a drawing names, like its arrows and shadows. */
function definitionsOf(content: string, svg: string): string {
  const names = new Set(Array.from(content.matchAll(/url\(#([^)]+)\)/g), ([, name]) => name))
  return [...names]
    .map((name) => {
      const start = svg.search(new RegExp(`<\\w+ id="${name.replace(/\W/g, '\\$&')}"`))
      const kind = /^<(\w+)/.exec(svg.slice(start, start + 40))?.[1]
      return kind && kind !== 'clipPath'
        ? svg.slice(start, svg.indexOf(`</${kind}>`, start) + kind.length + 3)
        : ''
    })
    .join('')
}

const drawingOf = (content: string, { x, y, width, height }: Box): string => {
  const [left, top, across, down] = [x, y, width, height].map(svgNumber)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${across}" height="${down}" viewBox="${left} ${top} ${across} ${down}">${content}</svg>`
}

const PAINT = /\s(?:fill|stroke|filter)[\w-]*="[^"]*"/g

/** A shape from side to side, with a line of its own width that Feishu then keeps inside. */
function plainShape(outline: string, width: number, node: FeishuBoardNode): string | null {
  const paint = writeSvgAttribute(
    `<g${outline.match(PAINT)?.join('') ?? ''}/>`,
    'stroke-width',
    String(width)
  ).slice(2)
  const size = { width: svgNumber(node.width), height: svgNumber(node.height) }
  const type = node.composite_shape?.type
  if (type === 'ellipse') {
    const [rx, ry] = [node.width / 2, node.height / 2].map(svgNumber)
    return `<ellipse cx="${rx}" cy="${ry}" rx="${rx}" ry="${ry}"${paint}`
  }
  const own = node.style?.border_radius
  const radii = [own?.top_left, own?.top_right, own?.bottom_left, own?.bottom_right].filter(
    (other) => other !== undefined
  )
  const radius = radii[0] ?? (type === 'round_rect' ? ROUND_RECT_RADIUS : 0)
  return /^(?:round_)?rect$/.test(type ?? '') && radii.every((other) => other === radius)
    ? `<rect x="0" y="0" width="${size.width}" height="${size.height}" rx="${radius}" ry="${radius}"${paint}`
    : null
}

/** A line between its own two ends, with its arrows as large as they are on a line 2 wide. */
function plainLine(path: string, node: FeishuBoardNode): string | null {
  const line = readBoardLine(readSvgAttribute(path, 'd') ?? '')
  const { start, end, captions } = node.connector ?? {}
  if (
    !line ||
    !start?.position ||
    !end?.position ||
    captions?.data.some(({ text }) => text?.trim()) ||
    [start, end].some(({ arrow_style: arrow = 'none' }) => !KNOWN_ARROWS.test(arrow))
  ) {
    return null
  }
  const [from, to] = [start.position, end.position].map(({ x, y }) => ({
    x: x - node.x,
    y: y - node.y
  }))
  return writeSvgAttribute(path, 'd', writeBoardLine(lengthenBoardLine(line, from, to)))
}

const isLoose = ({ connector }: FeishuBoardNode): boolean =>
  !connector?.start?.attached_object && !connector?.end?.attached_object

/** Reads which parts of a board would not look the same made from their nodes alone. */
export function readUndescribedBoardParts(
  svg: string,
  nodes: readonly FeishuBoardNode[]
): UndescribedBoardParts {
  const known = new Map(nodes.map((node) => [node.id, node]))
  const anchors = new Set(
    nodes.flatMap(({ connector }) =>
      [connector?.start, connector?.end].map((end) => end?.attached_object?.id)
    )
  )
  const parts: string[] = []
  const found: UndescribedBoardParts = {
    drawing: '',
    drawn: new Set(),
    pictures: new Map(),
    widths: new Map()
  }

  const read = (group: BoardSvgGroup, node: FeishuBoardNode): void => {
    const outline = /<(?:path|rect|ellipse)\b[^>]*\/>/.exec(
      group.content.replace(/<clipPath\b[\s\S]*?<\/clipPath>/g, '')
    )?.[0]
    const isCut = !node.connector && outline?.includes(' clip-path=')
    const width = Number(readSvgAttribute(outline ?? '', 'stroke-width')) / (isCut ? 2 : 1)
    // Between shapes Feishu bends a curve by itself.
    const isLooseCurve = node.connector?.shape === 'curve' && isLoose(node)
    if (!outline || !width || (width === usualBoardLineWidth(node) && !isLooseCurve)) {
      return
    }
    found.widths.set(node.id, width)
    const isShape = node.type === 'composite_shape' && !node.text?.text
    if (!node.connector && !isShape) {
      return
    }
    const plain = isShape
      ? plainShape(outline, width, node)
      : isLoose(node) && plainLine(outline, node)
    if (plain && !node.parent_id && !anchors.has(node.id)) {
      parts.push(boardGroupMarkup({ ...group, content: plain }))
      found.drawn.add(node.id)
      return
    }
    const box = isShape
      ? { x: 0, y: 0, width: node.width, height: node.height }
      : lineBox(outline, width, node)
    if (box) {
      const code = drawingOf(definitionsOf(group.content, svg) + group.content, box)
      // Feishu puts the names of all pictures in one drawing when it exports the board.
      const own = `-${node.id.replace(/\W/g, '-')}`
      found.pictures.set(node.id, {
        ...box,
        x: node.x + box.x,
        y: node.y + box.y,
        code: code.replace(/( id="|url\(#)([^")]+)/g, `$1$2${own}`)
      })
    }
  }
  rewriteBoardGroups(svg, (group) => {
    const node = known.get(group.id)
    if (node) {
      read(group, node)
    }
    return ''
  })
  if (parts.length > 0) {
    const drawn = nodes.filter(({ id }) => found.drawn.has(id))
    const [width, height] = [
      drawn.map((node) => node.x + node.width),
      drawn.map((node) => node.y + node.height)
    ].map((ends) => Math.max(1, ...ends))
    const definitions = scaleBoardShadows(definitionsOf(parts.join(''), svg), true).replace(
      /<g transform="scale\([^)]*\)">([\s\S]*?)<\/g>/g,
      '$1'
    )
    found.drawing = drawingOf(`<defs>${definitions}</defs>${parts.join('')}`, {
      x: 0,
      y: 0,
      width,
      height
    })
  }
  return found
}
