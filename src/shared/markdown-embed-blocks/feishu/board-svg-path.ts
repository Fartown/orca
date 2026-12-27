import { svgNumber } from './board-svg-markup'

export type BoardPoint = { x: number; y: number }
export type BoardPathPart = { command: string; values: number[] }

const VALUE_COUNTS: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6, A: 7, Z: 0 }
const CURVE_STEPS = 32
export const ARC_STEPS = 8

export const pointBetween = (a: BoardPoint, b: BoardPoint, share: number): BoardPoint => ({
  x: a.x + (b.x - a.x) * share,
  y: a.y + (b.y - a.y) * share
})

export const pointDistance = (a: BoardPoint, b: BoardPoint): number =>
  Math.hypot(b.x - a.x, b.y - a.y)

/** Null for a path written with other commands than Feishu's export uses. */
export function readBoardPathParts(d: string): BoardPathPart[] | null {
  const parts = [...d.matchAll(/([a-df-z])([^a-df-z]*)/gi)].map(([, command, rest]) => ({
    command,
    values: (rest.match(/-?(?:\d*\.\d+|\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)
  }))
  return parts.length > 0 &&
    parts.every(({ command, values }) => values.length === VALUE_COUNTS[command])
    ? parts
    : null
}

export const writeBoardPathParts = (parts: readonly BoardPathPart[]): string =>
  parts.map(({ command, values }) => [command, ...values.map(svgNumber)].join(' ')).join(' ')

export const partEnd = ({ values }: BoardPathPart): BoardPoint => ({
  x: values.at(-2) ?? 0,
  y: values.at(-1) ?? 0
})

/** Both halves of a curve, given as its two ends with the two control points between them. */
export function splitCurve(points: readonly BoardPoint[], share: number): BoardPoint[][] {
  const [start, first, second, end] = points
  const a = pointBetween(start, first, share)
  const b = pointBetween(first, second, share)
  const c = pointBetween(second, end, share)
  const d = pointBetween(a, b, share)
  const e = pointBetween(b, c, share)
  const middle = pointBetween(d, e, share)
  return [
    [start, a, d, middle],
    [middle, e, c, end]
  ]
}

function arcPoints(from: BoardPoint, values: readonly number[]): BoardPoint[] {
  const [rx, ry, , large, sweep, x, y] = values
  // On a circle of radius 1, where the arc is as long as it is wide.
  const start = { x: from.x / rx, y: from.y / ry }
  const end = { x: x / rx, y: y / ry }
  const half = pointDistance(start, end) / 2
  const height = Math.sqrt(Math.max(0, 1 - half * half))
  const side = (large === sweep ? -1 : 1) * (half ? height / (half * 2) : 0)
  const center = {
    x: (start.x + end.x) / 2 - side * (end.y - start.y),
    y: (start.y + end.y) / 2 + side * (end.x - start.x)
  }
  const angle = Math.atan2(start.y - center.y, start.x - center.x)
  let turn = Math.atan2(end.y - center.y, end.x - center.x) - angle
  turn += sweep && turn < 0 ? Math.PI * 2 : !sweep && turn > 0 ? -Math.PI * 2 : 0
  const radius = Math.max(1, half)
  return Array.from({ length: ARC_STEPS + 1 }, (_, step) => {
    const at = angle + (turn * step) / ARC_STEPS
    return {
      x: (center.x + radius * Math.cos(at)) * rx,
      y: (center.y + radius * Math.sin(at)) * ry
    }
  })
}

/** Points on one part of a path, close enough to each other to measure it by. */
export function boardPathPoints(from: BoardPoint, part: BoardPathPart): BoardPoint[] {
  const { command, values } = part
  const to = partEnd(part)
  if (command === 'Z') {
    return []
  }
  if (command === 'M') {
    return [to]
  }
  if (command === 'A') {
    return arcPoints(from, values)
  }
  if (command === 'L') {
    return [from, to]
  }
  const control = { x: values[0], y: values[1] }
  const controls =
    command === 'C'
      ? [from, control, { x: values[2], y: values[3] }, to]
      : [from, pointBetween(from, control, 2 / 3), pointBetween(to, control, 2 / 3), to]
  return Array.from(
    { length: CURVE_STEPS + 1 },
    (_, step) => splitCurve(controls, step / CURVE_STEPS)[0][3]
  )
}
