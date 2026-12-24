import {
  partEnd,
  pointBetween,
  pointDistance,
  readBoardPathParts,
  splitCurve,
  writeBoardPathParts,
  type BoardPathPart,
  type BoardPoint
} from './board-svg-path'

/** From corner to corner, or, where it is curved, with two handles between each of its points. */
export type BoardLine = {
  points: readonly BoardPoint[]
  isCurved: boolean
  isRounded: boolean
}

const CORNER = 8

/** Where the way from `before` to `from` meets the way back from `next` to `to`. */
function crossing(before: BoardPoint, from: BoardPoint, to: BoardPoint, next: BoardPoint) {
  const come = { x: from.x - before.x, y: from.y - before.y }
  const go = { x: to.x - next.x, y: to.y - next.y }
  const turn = come.x * go.y - come.y * go.x
  const along = ((to.x - from.x) * go.y - (to.y - from.y) * go.x) / turn
  return Number.isFinite(along) ? pointBetween(before, from, 1 + along) : from
}

/** The line of a connector; null when it is not one line. */
export function readBoardLine(d: string): BoardLine | null {
  const parts = readBoardPathParts(d) ?? []
  const [move, ...rest] = parts
  if (
    move?.command !== 'M' ||
    rest.length === 0 ||
    rest.some(({ command }) => /[MZQ]/.test(command))
  ) {
    return null
  }
  const ends = parts.map(partEnd)
  if (rest.some(({ command }) => command === 'C')) {
    const handles = rest.flatMap(({ command, values: [a, b, c, e] }, index) => {
      const [from, to] = [ends[index], ends[index + 1]]
      // A straight piece is a curve with its handles on the way.
      return command === 'C'
        ? [{ x: a, y: b }, { x: c, y: e }, to]
        : [pointBetween(from, to, 1 / 3), pointBetween(from, to, 2 / 3), to]
    })
    const isRead = rest.every(({ command }) => command === 'C' || command === 'L')
    return isRead ? { points: [ends[0], ...handles], isCurved: true, isRounded: false } : null
  }
  if (rest.at(-1)?.command === 'A') {
    return null
  }
  const points: BoardPoint[] = []
  parts.forEach(({ command }, index) => {
    if (command === 'A') {
      points[points.length - 1] = crossing(
        ends[index - 2] ?? ends[0],
        ends[index - 1],
        ends[index],
        ends[index + 1]
      )
    } else {
      points.push(ends[index])
    }
  })
  return { points, isCurved: false, isRounded: rest.some(({ command }) => command === 'A') }
}

const lengthOf = (points: readonly BoardPoint[]): number =>
  points.reduce(
    (total, point, index) => total + (index ? pointDistance(points[index - 1], point) : 0),
    0
  )

const curvesOf = ({ points }: BoardLine): BoardPoint[][] =>
  Array.from({ length: (points.length - 1) / 3 }, (_, index) =>
    points.slice(index * 3, index * 3 + 4)
  )

/** Where words at a share of the line stand, and which way the line goes there. */
export function boardLinePlace(
  line: BoardLine,
  share: number
): { at: BoardPoint; from: BoardPoint; to: BoardPoint } {
  if (line.isCurved) {
    const curves = curvesOf(line)
    const index = Math.min(curves.length - 1, Math.floor(share * curves.length))
    const [[, , from, at], [, to]] = splitCurve(curves[index], share * curves.length - index)
    return { at, from, to }
  }
  const { points } = line
  let left = lengthOf(points) * share
  for (let index = 1; index < points.length; index += 1) {
    const [from, to] = [points[index - 1], points[index]]
    const step = pointDistance(from, to)
    if (left <= step || index === points.length - 1) {
      return { at: pointBetween(from, to, step ? left / step : 0), from, to }
    }
    left -= step
  }
  return { at: points[0], from: points[0], to: points[0] }
}

/** Moves the start along the line. A curve takes the handle of that end along, as Feishu does. */
function moveStart(line: BoardLine, amount: number): BoardLine {
  const [start, handle, ...others] = line.points
  const ahead = line.points.find((point) => pointDistance(start, point) > 0.01)
  if (amount <= 0 || !ahead) {
    return line
  }
  const moved = pointBetween(start, ahead, amount / pointDistance(start, ahead))
  const next = line.isCurved
    ? { x: handle.x + moved.x - start.x, y: handle.y + moved.y - start.y }
    : handle
  return { ...line, points: [moved, next, ...others] }
}

const reversed = (line: BoardLine): BoardLine => ({ ...line, points: line.points.toReversed() })

/** The line as it was before its ends made room for arrows. */
export function lengthenBoardLine(line: BoardLine, start: BoardPoint, end: BoardPoint): BoardLine {
  const from = (place: BoardPoint, { points, ...rest }: BoardLine): BoardLine => {
    const [first, handle, ...others] = points
    const next = line.isCurved
      ? { x: handle.x + place.x - first.x, y: handle.y + place.y - first.y }
      : handle
    return { ...rest, points: [place, next, ...others] }
  }
  return reversed(from(end, reversed(from(start, line))))
}

/** Null when nothing is left of it. */
export function shortenBoardLine(line: BoardLine, start: number, end: number): BoardLine | null {
  return lengthOf(line.points) > start + end
    ? reversed(moveStart(reversed(moveStart(line, start)), end))
    : null
}

/** Each corner is as round as half of the way to it, and half of the way on, leave room for. */
function roundedParts(points: readonly BoardPoint[]): BoardPathPart[] {
  let at = points[0]
  return points.slice(1).flatMap((point, index): BoardPathPart[] => {
    const next = points[index + 2]
    const [come, go] = [pointDistance(at, point), next ? pointDistance(point, next) : 0]
    const turn = next
      ? (point.x - at.x) * (next.y - point.y) - (point.y - at.y) * (next.x - point.x)
      : 0
    if (!next || Math.abs(turn) < 0.01) {
      at = point
      return [{ command: 'L', values: [point.x, point.y] }]
    }
    const cosine =
      ((at.x - point.x) * (next.x - point.x) + (at.y - point.y) * (next.y - point.y)) / (come * go)
    const tangent = Math.sqrt((1 - cosine) / (1 + cosine))
    const reach = Math.min(CORNER / tangent, come / 2, go / 2)
    const from = pointBetween(point, at, reach / come)
    at = pointBetween(point, next, reach / go)
    const radius = reach * tangent
    return [
      { command: 'L', values: [from.x, from.y] },
      { command: 'A', values: [radius, radius, 0, 0, turn > 0 ? 1 : 0, at.x, at.y] }
    ]
  })
}

export function writeBoardLine(line: BoardLine): string {
  const { points, isCurved, isRounded } = line
  const rest = isCurved
    ? curvesOf(line).map(([, ...ends]) => ({
        command: 'C',
        values: ends.flatMap(({ x, y }) => [x, y])
      }))
    : isRounded
      ? roundedParts(points)
      : points.slice(1).map(({ x, y }) => ({ command: 'L', values: [x, y] }))
  return writeBoardPathParts([{ command: 'M', values: [points[0].x, points[0].y] }, ...rest])
}
