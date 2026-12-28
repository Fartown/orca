import { getWheelDeltaPixels } from '@/lib/editor/view-state/image-viewer-zoom'
import type { BoardView } from '../../../../shared/markdown-embed-blocks/board/board-view'

/** The most one wheel event zooms, which makes a mouse wheel's notch a quarter. */
const NOTCH = 22.3
/** Browsers tell of a pinch as this many times the logarithm of its scale, so it is followed exactly. */
const PER_ZOOM = 100
/** A picture follows the wheel for as far as it turns, up to this much at once. */
const PER_PICTURE_ZOOM = 500
const PICTURE_NOTCH = 175

/** A pinch on a trackpad, which only Safari tells of like this: `scale` is since its start. */
type Pinch = Event & { scale: number; clientX: number; clientY: number }

declare global {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- merges with the DOM's own
  interface HTMLElementEventMap {
    gesturestart: Pinch
    gesturechange: Pinch
  }
}

/**
 * Lets the wheel and a pinch on a trackpad work on a drawing. One that fills the window is moved by
 * the wheel, and zoomed with Ctrl; a picture or a diagram is zoomed at once. In the document it is
 * only zoomed, and the wheel alone stays with the page.
 */
export function followBoardWheel(
  canvas: HTMLElement,
  view: BoardView,
  alwaysZooms = false
): () => void {
  const onWheel = (event: WheelEvent): void => {
    // A pinch on a trackpad arrives as Ctrl and the wheel.
    const isPinch = event.ctrlKey || event.metaKey
    const zooms = alwaysZooms || isPinch
    if (!zooms && !view.isFilling()) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const x = getWheelDeltaPixels(event.deltaX, event.deltaMode)
    const y = getWheelDeltaPixels(event.deltaY, event.deltaMode)
    if (zooms) {
      const [most, perZoom] = isPinch ? [NOTCH, PER_ZOOM] : [PICTURE_NOTCH, PER_PICTURE_ZOOM]
      const turned = Math.min(most, Math.max(-most, y))
      view.zoomAt(Math.exp(-turned / perZoom), { x: event.clientX, y: event.clientY })
    } else {
      view.panBy(event.shiftKey && x === 0 ? { x: -y, y: 0 } : { x: -x, y: -y })
    }
  }
  let last = 1
  const onPinch = (event: Pinch): void => {
    const { scale, clientX, clientY } = event
    event.preventDefault()
    if (event.type === 'gesturechange') {
      view.zoomAt(scale / last, { x: clientX, y: clientY })
    }
    last = scale
  }
  const stopped = new AbortController()
  const options = { passive: false, signal: stopped.signal }
  canvas.addEventListener('wheel', onWheel, options)
  // Fingers on a screen are followed as pointers.
  if (navigator.maxTouchPoints === 0) {
    canvas.addEventListener('gesturestart', onPinch, options)
    canvas.addEventListener('gesturechange', onPinch, options)
  }
  return () => stopped.abort()
}
