import type { PanZoomPoint } from '../../document-preview/pan-zoom-view'

/** A press that moves less than this is a click; a finger is less steady. */
const CLICK_SLOP = 4
const TAP_SLOP = 8

const distance = (a: PanZoomPoint, b: PanZoomPoint): number => Math.hypot(a.x - b.x, a.y - b.y)
const between = (a: PanZoomPoint, b: PanZoomPoint): PanZoomPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2
})

/** Turns one pointer dragging, or two fingers pinching, on `canvas` into moves of its drawing. */
export function followBoardPointers(
  canvas: HTMLElement,
  signal: AbortSignal,
  on: {
    follows: (event: PointerEvent) => boolean
    onPan: (delta: PanZoomPoint) => void
    onPinch: (factor: number, from: PanZoomPoint, to: PanZoomPoint) => void
  }
): { wasDragged: () => boolean } {
  const pointers = new Map<number, PanZoomPoint>()
  let start: PanZoomPoint = { x: 0, y: 0 }
  let dragged = false

  const onDown = (event: PointerEvent): void => {
    if (event.button !== 0 || pointers.size === 2) {
      return
    }
    if (pointers.size === 0) {
      start = { x: event.clientX, y: event.clientY }
      dragged = false
    }
    if (on.follows(event)) {
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    }
  }
  const onMove = (event: PointerEvent): void => {
    const last = pointers.get(event.pointerId)
    if (!last) {
      return
    }
    const point = { x: event.clientX, y: event.clientY }
    const other = Array.from(pointers).find(([id]) => id !== event.pointerId)?.[1]
    if (!dragged) {
      const slop = event.pointerType === 'touch' ? TAP_SLOP : CLICK_SLOP
      if (!other && distance(start, point) < slop) {
        return
      }
      dragged = true
      canvas.dataset.dragging = 'true'
    }
    // Only a drag takes the pointer: a captured press would lose what it was on.
    if (!canvas.hasPointerCapture(event.pointerId)) {
      canvas.setPointerCapture(event.pointerId)
    }
    if (other) {
      on.onPinch(
        distance(point, other) / Math.max(1, distance(last, other)),
        between(last, other),
        between(point, other)
      )
    } else {
      on.onPan({ x: point.x - last.x, y: point.y - last.y })
    }
    pointers.set(event.pointerId, point)
  }
  const onEnd = (event: PointerEvent): void => {
    pointers.delete(event.pointerId)
    if (pointers.size === 0) {
      delete canvas.dataset.dragging
    }
  }
  canvas.addEventListener('pointerdown', onDown, { signal })
  canvas.addEventListener('pointermove', onMove, { signal })
  canvas.addEventListener('pointerup', onEnd, { signal })
  canvas.addEventListener('pointercancel', onEnd, { signal })
  return { wasDragged: () => dragged }
}
