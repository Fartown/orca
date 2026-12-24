import { readSvgAttribute, svgNumber, writeSvgAttribute } from './board-svg-markup'
import {
  boardPathPoints,
  partEnd,
  readBoardPathParts,
  writeBoardPathParts,
  type BoardPathPart
} from './board-svg-path'

type Size = { width: number; height: number }
type Span = { from: number; to: number }
type Move = { scale: number; shift: number }

/** How a line `half` its width to each side moves to be inside `size`, wherever it ends there. */
function moveInside({ from, to }: Span, size: number, half: number): Move {
  const start = from > -0.01 && from < half ? half : from
  const end = to < size + 0.01 && to > size - half ? size - half : to
  if (to - from < 0.01) {
    return { scale: 1, shift: start - from || end - to }
  }
  const scale = (end - start) / (to - from)
  return { scale, shift: start - from * scale }
}

const spanOf = (values: readonly number[]): Span => ({
  from: Math.min(...values),
  to: Math.max(...values)
})

const attributes = (tag: string, names: readonly string[]): number[] =>
  names.map((name) => Number(readSvgAttribute(tag, name) ?? 0))

const withAttributes = (tag: string, values: Record<string, number>): string =>
  Object.entries(values).reduce(
    (written, [name, value]) => writeSvgAttribute(written, name, svgNumber(value)),
    tag
  )

function insetRect(tag: string, size: Size, half: number): string {
  const [x, y, width, height, radius] = attributes(tag, ['x', 'y', 'width', 'height', 'rx'])
  const across = moveInside({ from: x, to: x + width }, size.width, half)
  const down = moveInside({ from: y, to: y + height }, size.height, half)
  const corner = Math.max(0, radius - half)
  return withAttributes(tag, {
    x: x * across.scale + across.shift,
    y: y * down.scale + down.shift,
    width: width * across.scale,
    height: height * down.scale,
    rx: corner,
    ry: corner
  })
}

function insetEllipse(tag: string, size: Size, half: number): string {
  const [cx, cy, rx, ry] = attributes(tag, ['cx', 'cy', 'rx', 'ry'])
  const across = moveInside({ from: cx - rx, to: cx + rx }, size.width, half)
  const down = moveInside({ from: cy - ry, to: cy + ry }, size.height, half)
  return withAttributes(tag, {
    cx: cx * across.scale + across.shift,
    cy: cy * down.scale + down.shift,
    rx: rx * across.scale,
    ry: ry * down.scale
  })
}

function insetPath(tag: string, size: Size, half: number): string {
  const parts = readBoardPathParts(readSvgAttribute(tag, 'd') ?? '')
  if (!parts) {
    return tag
  }
  let at = { x: 0, y: 0 }
  const points = parts.flatMap((part) => {
    const found = boardPathPoints(at, part)
    at = part.command === 'Z' ? at : partEnd(part)
    return found
  })
  const across = moveInside(spanOf(points.map(({ x }) => x)), size.width, half)
  const down = moveInside(spanOf(points.map(({ y }) => y)), size.height, half)
  const moved = parts.map(({ command, values }): BoardPathPart => {
    const radii = command === 'A' ? 5 : 0
    return {
      command,
      values: values.map((value, index) => {
        const { scale, shift } = (index - radii) % 2 === 0 ? across : down
        return index >= radii
          ? value * scale + shift
          : index < 2
            ? value * (index ? down : across).scale
            : value
      })
    }
  })
  return writeSvgAttribute(tag, 'd', writeBoardPathParts(moved))
}

/**
 * Feishu draws the border of a shape inside it, so that shapes next to each other never share one.
 * Its export draws most borders on the edge, half of them outside.
 */
export function insetBoardOutline(content: string, size: Size): string {
  return content.replace(/<(rect|ellipse|path)\b[^>]*\/>/g, (tag, name: string) => {
    const stroke = readSvgAttribute(tag, 'stroke') ?? 'none'
    const half = Number(readSvgAttribute(tag, 'stroke-width') ?? 1) / 2
    if (stroke === 'none' || !(half > 0) || size.width <= half * 4 || size.height <= half * 4) {
      return tag
    }
    return name === 'rect'
      ? insetRect(tag, size, half)
      : name === 'ellipse'
        ? insetEllipse(tag, size, half)
        : insetPath(tag, size, half)
  })
}
