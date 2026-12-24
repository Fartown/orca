import {
  boardPathPoints,
  partEnd,
  pointBetween,
  pointDistance,
  readBoardPathParts,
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

/** Moves the start into the line. A curve takes the handle of that end along, as Feishu does. */
function moveStart(line: BoardLine, amount: number): BoardLine {
  const [first, ...rest] = line
  if (amount <= 0 || lengthOf(first.points) <= amount || first.command === 'A') {
    return line
  }
  const [start] = first.points
  const ahead = first.values
    .flatMap((x, index) => (index % 2 ? [] : [{ x, y: first.values[index + 1] }]))
    .find((point) => pointDistance(start, point) > 0.01)
  if (!ahead) {
    return line
  }
  const moved = pointBetween(start, ahead, amount / pointDistance(start, ahead))
  const [x, y, ...others] = first.values
  const values =
    first.command === 'C' ? [x + moved.x - start.x, y + moved.y - start.y, ...others] : first.values
  return [segmentFrom(moved, first.command, values), ...rest]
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

export const shortenBoardLine = (line: BoardLine, start: number, end: number): BoardLine =>
  reversed(moveStart(reversed(moveStart(line, start)), end))

export const writeBoardLine = (line: BoardLine): string =>
  writeBoardPathParts([{ command: 'M', values: toValues([line[0].points[0]]) }, ...line])
