import {
  ARC_STEPS,
  boardPathPoints,
  partEnd,
  pointBetween,
  pointDistance,
  readBoardPathParts,
  writeBoardPathParts,
  type BoardPathPart,
  type BoardPoint
} from './board-svg-path'

type Size = { width: number; height: number }
/** A corner of an outline, or where one of its curves ends; `curve` holds what bends that one. */
type OutlinePoint = BoardPoint & {
  curve?: readonly number[]
  isRounded?: boolean
  /** On top of how round the corners of such a shape are. */
  extraRadius?: number
}
type Outline = { points: readonly OutlinePoint[]; isClosed: boolean }

/** How round corners are, those that point inwards apart; `isFixed` for a round no line widens. */
type Roundness = { outside?: number; inside?: number; isFixed?: boolean }

const ARROW: Roundness = { inside: 0, isFixed: true }
/** Too little to see, but such a corner shares its sides with the next ones like any round one. */
const HARDLY_ROUND = 0.001
/** Only those of its points that reach the edge are rounded, which the export does not do. */
const BURST: Roundness = { outside: 0, inside: HARDLY_ROUND }
const ROUNDNESS: Record<string, Roundness> = {
  octagon: { outside: 2 },
  delay_shape: { outside: 2 },
  document_shape: { outside: 6 },
  data_store2: { outside: 6 },
  data_store3: { outside: 6 },
  rect_bubble: { outside: 6, inside: 3 },
  component_shape: { outside: 6, inside: 0, isFixed: true },
  trapezoid: { isFixed: true },
  forward_arrow: ARROW,
  backward_arrow: ARROW,
  double_arrow: ARROW,
  star2: BURST,
  star3: BURST,
  star4: BURST
}

/** These stay as they are once rounded: one hardly gets smaller, the others leave their box. */
const AS_ROUNDED = new Set(['trapezoid', 'rect_bubble', 'component_shape', 'octagon'])

/** Above 0 where the way from `a` over `b` to `c` turns right, as it does around a whole outline. */
const turnAt = (a: BoardPoint, b: BoardPoint, c: BoardPoint): number =>
  (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)

function withoutStops({ points, isClosed }: Outline): Outline {
  const kept = points.filter((point, index) => {
    const isEnd = index === 0 || index === points.length - 1
    if (point.isRounded || point.curve || (isEnd && !isClosed)) {
      return true
    }
    const before = points[(index || points.length) - 1]
    const after = points[(index + 1) % points.length]
    const length = pointDistance(before, point) * pointDistance(point, after)
    return Boolean(after.curve) || Math.abs(turnAt(before, point, after)) > length * 0.001
  })
  return { points: kept, isClosed }
}

/** The outline of an exported shape, each of its rounded corners back in one point. */
function readOutline(d: string): Outline | null {
  const points: OutlinePoint[] = []
  let before: BoardPoint = { x: 0, y: 0 }
  let at = before
  const parts = readBoardPathParts(d)
  for (const part of parts ?? []) {
    const { command, values } = part
    if (command === 'Z') {
      break
    }
    let corner = at
    if (command === 'Q') {
      corner = { x: values[0], y: values[1] }
    } else if (command === 'A') {
      const [radius, , , isLong] = values
      const half = pointDistance(at, partEnd(part)) / (radius * 2)
      if (isLong || half >= 1) {
        return null
      }
      const reach = (radius * half) / Math.sqrt(1 - half * half)
      corner = pointBetween(before, at, 1 + reach / pointDistance(before, at))
    }
    before = corner
    at = partEnd(part)
    points.push(
      command === 'Q' || command === 'A'
        ? { ...corner, isRounded: true }
        : command === 'C'
          ? { ...at, curve: values.slice(0, 4) }
          : at
    )
  }
  return points.length > 1
    ? withoutStops({ points, isClosed: parts?.at(-1)?.command === 'Z' })
    : null
}

type RoundedPath = { parts: BoardPathPart[]; reached: BoardPoint[] }

/**
 * Rounds corners the way a canvas does, none of them over more than half of a side it shares.
 * `reached` are the places Feishu measures the outcome by: the middle of each corner and side.
 */
function roundCorners({ points, isClosed }: Outline, radii: readonly number[]): RoundedPath {
  const towards = (index: number, step: number): BoardPoint => {
    const other = (index + step + points.length) % points.length
    return radii[other] > 0 ? pointBetween(points[index], points[other], 0.5) : points[other]
  }
  const start = isClosed && radii[0] > 0 ? towards(0, -1) : points[0]
  const parts: BoardPathPart[] = [{ command: 'M', values: [start.x, start.y] }]
  const reached: BoardPoint[] = [start]
  let at = start
  const add = (part: BoardPathPart, places: readonly BoardPoint[]): void => {
    parts.push(part)
    reached.push(...places)
    at = partEnd(part)
  }
  points.forEach((point, index) => {
    const { x, y, curve } = point
    if (curve) {
      const part = { command: 'C', values: [...curve, x, y] }
      add(part, boardPathPoints(at, part))
      return
    }
    if (!(radii[index] > 0)) {
      if (index > 0) {
        add({ command: 'L', values: [x, y] }, [point])
      }
      return
    }
    const before = towards(index, -1)
    const after = towards(index, 1)
    if (radii[index] === HARDLY_ROUND) {
      add({ command: 'L', values: [x, y] }, [point])
      return
    }
    const [come, go] = [pointDistance(before, point), pointDistance(point, after)]
    const cosine =
      ((before.x - x) * (after.x - x) + (before.y - y) * (after.y - y)) / (come * go || 1)
    const tangent = Math.sqrt((1 - cosine) / (1 + cosine))
    const reach = Math.min(radii[index] / tangent, come / 2, go / 2)
    const from = pointBetween(point, before, reach / come)
    const to = pointBetween(point, after, reach / go)
    const radius = reach * tangent
    const sweep = turnAt(before, point, after) > 0 ? 1 : 0
    const arc = { command: 'A', values: [radius, radius, 0, 0, sweep, to.x, to.y] }
    add({ command: 'L', values: [from.x, from.y] }, [before])
    add(arc, [boardPathPoints(from, arc)[ARC_STEPS / 2], after])
  })
  return { parts: isClosed ? [...parts, { command: 'Z', values: [] }] : parts, reached }
}

/** Rounded corners reach less far, and Feishu stretches the outline by what is missing. */
function stretchInto({ parts, reached }: RoundedPath, { width, height }: Size): BoardPathPart[] {
  const [across, down] = [
    { places: reached.map(({ x }) => x), size: width },
    { places: reached.map(({ y }) => y), size: height }
  ].map(({ places, size }) => {
    const start = Math.min(...places)
    return { start, scale: size / (Math.max(...places) - start) }
  })
  return parts.map(({ command, values }) => {
    const radii = command === 'A' ? 5 : 0
    return {
      command,
      values: values.map((value, index) => {
        const { start, scale } = (index - radii) % 2 ? down : across
        return index >= radii
          ? value * scale - start
          : index < 2
            ? value * (index ? down : across).scale
            : value
      })
    }
  })
}

/** The end of a page is a wave as high for any page: two handles and an end, across in widths. */
const PAGE_END = [
  [1, -8.5, 0.9928, -8.02, 0.9872, -8.41],
  [0.8922, -14.95, 0.7416, -19.64, 0.4904, -7.49],
  [0.2803, 2.67, 0.093, -0.41, 0.0037, -7.2],
  [0.0013, -7.38, 0, -7.69, 0, -8.03]
]

function pageOutline({ width, height }: Size): Outline {
  const wave = PAGE_END.map((values): OutlinePoint => {
    const curve = values.map((value, index) => (index % 2 ? height + value : width * value))
    return { x: curve[4], y: curve[5], curve: curve.slice(0, 4) }
  })
  return {
    points: [
      { x: 0, y: height - 8.03 },
      { x: 0, y: 0, isRounded: true },
      { x: width, y: 0, isRounded: true },
      { x: width, y: height - 9.29 },
      ...wave
    ],
    isClosed: true
  }
}

const STEP_POINT = 34

function stepOutline({ width, height }: Size, shoulder: number, hasNotch: boolean): Outline {
  const corner = (x: number, y: number, extraRadius = 0) => ({ x, y, extraRadius, isRounded: true })
  const points = [
    corner(0, 0),
    corner(shoulder, 0, 1),
    corner(width, height / 2),
    corner(shoulder, height, 1),
    corner(0, height)
  ]
  return {
    points: hasNotch ? [...points, corner(STEP_POINT, height / 2)] : points,
    isClosed: true
  }
}

function outlineOf(d: string, type: string, size: Size, half: number): Outline | null {
  switch (type) {
    case 'document_shape':
      return pageOutline(size)
    case 'step':
      return stepOutline(size, size.width - STEP_POINT - half, true)
    case 'step2':
      return stepOutline(size, size.width - STEP_POINT, false)
    default:
      return readOutline(d)
  }
}

/** The outline of a shape as a board draws it; `half` is what its line adds to each side. */
export function boardOutlinePath(d: string, type: string, size: Size, half: number): string {
  const outline = outlineOf(d, type, size, half)
  if (!outline) {
    return d
  }
  const roundness = ROUNDNESS[type] ?? {}
  const { outside = 1, inside = 1, isFixed = false } = roundness
  const { points } = outline
  const isAtEdge = ({ x, y }: BoardPoint): boolean =>
    Math.min(x, size.width - x, y, size.height - y) < 0.1
  const radii = points.map((point, index) => {
    if (roundness === BURST && !isAtEdge(point)) {
      return HARDLY_ROUND
    }
    if (!point.isRounded && roundness !== BURST) {
      return 0
    }
    const before = points[(index || points.length) - 1]
    const after = points[(index + 1) % points.length]
    return turnAt(before, point, after) < 0
      ? inside
      : outside + (isFixed ? 0 : half) + (point.extraRadius ?? 0)
  })
  if (!radii.some((radius) => radius > 0)) {
    return d
  }
  const rounded = roundCorners(outline, radii)
  return writeBoardPathParts(AS_ROUNDED.has(type) ? rounded.parts : stretchInto(rounded, size))
}

/** A rectangle with a radius for each corner, from the top left one on. */
export const boardRectanglePath = ({ width, height }: Size, radii: readonly number[]): string =>
  writeBoardPathParts(
    roundCorners(
      {
        points: [
          { x: 0, y: 0 },
          { x: width, y: 0 },
          { x: width, y: height },
          { x: 0, y: height }
        ],
        isClosed: true
      },
      radii
    ).parts
  )
