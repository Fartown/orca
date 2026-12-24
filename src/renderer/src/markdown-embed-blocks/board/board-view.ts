import { getWheelDeltaPixels } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import {
  clampPanZoom,
  containPanZoomView,
  getFittedPanZoomView,
  getMaxPanZoom,
  getMinPanZoom,
  getPanZoomFitScale,
  getPanZoomViewOffset,
  panView,
  zoomViewAt,
  type PanZoomPoint,
  type PanZoomSize,
  type PanZoomView
} from '../../../../shared/document-preview/pan-zoom-view'
import { followBoardPointers } from './board-pointers'

/** The reader's place in the document's view of a drawing, kept while its content is away. */
export type BoardMemory = { view: PanZoomView | null }

/** One unit of the drawing is `scale` pixels; its corner is at `x`, `y` on the canvas. */
export type BoardPlacement = { scale: number; x: number; y: number }

export type BoardView = ReturnType<typeof createBoardView>

const WINDOW_PADDING = 32
const SETTLE_MS = 160
/** The most one wheel event zooms, which makes a mouse wheel's notch a quarter. */
const WHEEL_NOTCH = 33.5
const WHEEL_ZOOM = 150

/**
 * Pans and zooms a drawing on its canvas by moving `layer` alone: nothing in the drawing is laid
 * out again. In the document the whole width is shown and the page keeps the wheel; filling the
 * window, the canvas is free and the wheel moves it.
 */
export function createBoardView(
  canvas: HTMLElement,
  layer: HTMLElement,
  content: PanZoomSize,
  memory: BoardMemory
) {
  const listeners = new Set<() => void>()
  const stopped = new AbortController()
  let viewport: PanZoomSize = { width: 0, height: 0 }
  let filling = false
  // Null is the fitted drawing, which follows the canvas as it changes size.
  let view = memory.view
  let placement: BoardPlacement = { scale: 1, x: 0, y: 0 }
  let frame = 0
  let settling: number | undefined

  const fitScale = (): number => getPanZoomFitScale(content, viewport, filling ? WINDOW_PADDING : 0)
  const current = (): PanZoomView => {
    const from = view ?? getFittedPanZoomView(content)
    return filling ? from : containPanZoomView(from, { content, viewport, fitScale: fitScale() })
  }
  const isFitted = (): boolean => Math.abs((view?.zoom ?? 1) - 1) < 0.001

  const place = (): void => {
    frame = 0
    const shown = current()
    const scale = fitScale() * shown.zoom
    placement = { scale, ...getPanZoomViewOffset(shown, viewport, scale) }
    layer.style.transform = `translate(${placement.x}px, ${placement.y}px) scale(${scale})`
    // At rest a finger on the drawing scrolls the page.
    canvas.style.touchAction = filling || !isFitted() ? 'none' : ''
    canvas.toggleAttribute('data-zoomed', !isFitted())
    listeners.forEach((listener) => listener())
  }
  const show = (next: PanZoomView | null): void => {
    view = next
    if (!filling) {
      memory.view = next
    }
    // Moved as one picture while it moves, then drawn sharp again where it stops.
    layer.style.willChange = 'transform'
    window.clearTimeout(settling)
    settling = window.setTimeout(() => (layer.style.willChange = ''), SETTLE_MS)
    frame ||= requestAnimationFrame(place)
  }
  const measure = (): void => {
    viewport = { width: canvas.clientWidth, height: canvas.clientHeight }
    place()
  }

  const middle = (): PanZoomPoint => ({ x: viewport.width / 2, y: viewport.height / 2 })
  const onCanvas = ({ x, y }: PanZoomPoint): PanZoomPoint => {
    const { left, top } = canvas.getBoundingClientRect()
    return { x: x - left, y: y - top }
  }
  const zoomBy = (factor: number, anchor = middle(), target = anchor): void => {
    const from = current()
    show(
      zoomViewAt({
        view: from,
        nextZoom: from.zoom * factor,
        anchor,
        target,
        content,
        viewport,
        fitScale: fitScale(),
        contain: !filling
      })
    )
  }
  const panBy = (delta: PanZoomPoint): void => {
    const from = current()
    show(panView(from, delta, fitScale() * from.zoom, content, filling ? null : viewport))
  }

  const onWheel = (event: WheelEvent): void => {
    // A pinch on a trackpad arrives as Ctrl and the wheel.
    const zooms = event.ctrlKey || event.metaKey
    if (!zooms && !filling) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const x = getWheelDeltaPixels(event.deltaX, event.deltaMode)
    const y = getWheelDeltaPixels(event.deltaY, event.deltaMode)
    if (zooms) {
      const turned = Math.min(WHEEL_NOTCH, Math.max(-WHEEL_NOTCH, y))
      zoomBy(Math.exp(-turned / WHEEL_ZOOM), onCanvas({ x: event.clientX, y: event.clientY }))
    } else {
      panBy(event.shiftKey && x === 0 ? { x: -y, y: 0 } : { x: -x, y: -y })
    }
  }
  canvas.addEventListener('wheel', onWheel, { passive: false, signal: stopped.signal })
  const pointers = followBoardPointers(canvas, stopped.signal, {
    // A finger on the drawing at rest is scrolling the page, not moving the drawing.
    follows: (event) => filling || !isFitted() || event.pointerType === 'mouse',
    onPan: panBy,
    onPinch: (factor, from, to) => zoomBy(factor, onCanvas(from), onCanvas(to))
  })
  const resized = new ResizeObserver(measure)
  resized.observe(canvas)
  measure()

  return {
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    placement: (): BoardPlacement => placement,
    percent: (): number => Math.round(placement.scale * 100),
    canZoomIn: (): boolean => current().zoom < getMaxPanZoom(fitScale()),
    canZoomOut: (): boolean => current().zoom > getMinPanZoom(fitScale()),
    wasDragged: pointers.wasDragged,
    zoomBy: (factor: number): void => zoomBy(factor),
    panBy,
    /** Brings a point of the drawing to the middle, shown at `scale` or as large as it already is. */
    centerOn: (point: PanZoomPoint, scale: number): void => {
      const zoom = Math.max(current().zoom, clampPanZoom(scale / fitScale(), fitScale()))
      show({ zoom, center: point })
    },
    fit: (): void => show(null),
    /** Call once the canvas has its new size; the document's own view waits for the way back. */
    setFilling: (fills: boolean): void => {
      if (fills !== filling) {
        filling = fills
        view = fills ? null : memory.view
        measure()
      }
    },
    dispose: (): void => {
      stopped.abort()
      resized.disconnect()
      cancelAnimationFrame(frame)
      window.clearTimeout(settling)
      layer.style.willChange = ''
    }
  }
}
