import {
  boardPathPoints,
  partEnd,
  pointBetween,
  pointDistance,
  readBoardPathParts,
  splitCurve,
  writeBoardPathParts,
  type BoardPathPart,
  type BoardPoint
} from './board-svg-path'

type Segment = BoardPathPart & { points: BoardPoint[] }
export type BoardLine = Segment[]

const segmentFrom = (from: BoardPoint, command: string, values: number[]): Segment => ({
  command,
  values,
  points: boardPathPoints(from, { command, values })
})

/** The line of a connector; null when it is not one line. */
export function readBoardLine(d: string): BoardLine | null {
  const [move, ...rest] = readBoardPathParts(d) ?? []
  if (
    move?.command !== 'M' ||
    rest.length === 0 ||
    rest.some(({ command }) => /[MZQ]/.test(command))
  ) {
    return null
  }
  let at = partEnd(move)
  return rest.map((part) => {
    const segment = segmentFrom(at, part.command, part.values)
    at = partEnd(part)
    return segment
  })
}

const lengthOf = (points: readonly BoardPoint[]): number =>
  points.reduce(
    (total, point, index) => total + (index ? pointDistance(points[index - 1], point) : 0),
    0
  )

export const boardLineLength = (line: BoardLine): number =>
  line.reduce((total, { points }) => total + lengthOf(points), 0)

export function boardLinePoint(line: BoardLine, along: number): BoardPoint {
  const points = line.flatMap((segment) => segment.points)
  let left = along
  for (let index = 1; index < points.length; index += 1) {
    const step = pointDistance(points[index - 1], points[index])
    if (step > 0 && left <= step) {
      return pointBetween(points[index - 1], points[index], Math.max(0, left) / step)
    }
    left -= step
  }
  return points.at(-1) ?? { x: 0, y: 0 }
}

const toValues = (points: readonly BoardPoint[]): number[] => points.flatMap(({ x, y }) => [x, y])

/** Cuts `amount` off the start; a first part that is shorter than that stays as it is. */
function trimStart(line: BoardLine, amount: number): BoardLine {
  const [first, ...rest] = line
  const length = lengthOf(first.points)
  if (amount <= 0 || length <= amount || first.command === 'A') {
    return line
  }
  const [start] = first.points
  const end = partEnd(first)
  if (first.command === 'L') {
    return [segmentFrom(pointBetween(start, end, amount / length), 'L', first.values), ...rest]
  }
  const [a, b, c, d] = first.values
  const curve = [start, { x: a, y: b }, { x: c, y: d }, end]
  let share = amount / length
  // A curve is not evenly fast; two corrections get closer than a pixel.
  for (let round = 0; round < 2; round += 1) {
    const [, ...cut] = splitCurve(curve, share)[0]
    share *= amount / (lengthOf(segmentFrom(start, 'C', toValues(cut)).points) || amount)
  }
  const [from, ...left] = splitCurve(curve, share)[1]
  return [segmentFrom(from, 'C', toValues(left)), ...rest]
}

const reversed = (line: BoardLine): BoardLine =>
  line.toReversed().map((segment) => {
    const { command, values, points } = segment
    const start = points[0]
    const [a, b, c, d, sweep] = values
    const turned =
      command === 'C' ? [c, d, a, b] : command === 'A' ? [a, b, c, d, sweep ? 0 : 1] : []
    return segmentFrom(partEnd(segment), command, [...turned, start.x, start.y])
  })

export const trimBoardLine = (line: BoardLine, start: number, end: number): BoardLine =>
  reversed(trimStart(reversed(trimStart(line, start)), end))

export const writeBoardLine = (line: BoardLine): string =>
  writeBoardPathParts([{ command: 'M', values: toValues([line[0].points[0]]) }, ...line])
