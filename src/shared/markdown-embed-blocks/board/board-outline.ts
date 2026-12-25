import type { PanZoomPoint } from '../../document-preview/pan-zoom-view'
import type { BoardPick } from './board-picks'
import { bodyOf } from './board-titles'
import type { BoardPlacement, BoardView } from './board-view'

/** The corners of a pick in the drawing's own pixels; one thing alone keeps the way it is turned. */
export function pickCorners(
  pick: BoardPick,
  { root, view }: { root: SVGSVGElement; view: BoardView }
): PanZoomPoint[] {
  const { left, top } = root.getBoundingClientRect()
  const { scale } = view.placement()
  const cornersOn = (box: DOMRectInit, toScreen?: DOMMatrix): PanZoomPoint[] => {
    const { x = 0, y = 0, width = 0, height = 0 } = box
    return [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height]
    ].map((corner) => {
      const point = new DOMPoint(...corner).matrixTransform(toScreen)
      return { x: (point.x - left) / scale, y: (point.y - top) / scale }
    })
  }
  if (pick.length === 1) {
    const body = bodyOf(pick[0])
    return cornersOn(body.getBBox(), body.getScreenCTM() ?? undefined)
  }
  const boxes = pick.map((element) => bodyOf(element).getBoundingClientRect())
  const x = Math.min(...boxes.map((box) => box.left))
  const y = Math.min(...boxes.map((box) => box.top))
  return cornersOn({
    x,
    y,
    width: Math.max(...boxes.map((box) => box.right)) - x,
    height: Math.max(...boxes.map((box) => box.bottom)) - y
  })
}

export const onCanvas = (
  corners: readonly PanZoomPoint[],
  { scale, x, y }: BoardPlacement
): PanZoomPoint[] => corners.map((corner) => ({ x: corner.x * scale + x, y: corner.y * scale + y }))

const directionOf = (from: PanZoomPoint, to: PanZoomPoint): PanZoomPoint | null => {
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  return length > 0 ? { x: (to.x - from.x) / length, y: (to.y - from.y) / length } : null
}

/** The same corners `margin` further out: a line has no inside, and small words would be covered. */
export function widened(corners: readonly PanZoomPoint[], margin: number): readonly PanZoomPoint[] {
  const [first, right, , down] = corners
  const across = directionOf(first, right)
  const along = directionOf(first, down) ?? { x: -(across?.y ?? 0), y: across?.x ?? 1 }
  const { x, y } = across ?? { x: along.y, y: -along.x }
  return corners.map((corner, index) => {
    const [outX, outY] = [index % 3 === 0 ? -margin : margin, index < 2 ? -margin : margin]
    return { x: corner.x + outX * x + outY * along.x, y: corner.y + outX * y + outY * along.y }
  })
}
