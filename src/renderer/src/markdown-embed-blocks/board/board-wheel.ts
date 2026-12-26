import { getWheelDeltaPixels } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import type { BoardView } from '../../../../shared/markdown-embed-blocks/board/board-view'

/** The most one wheel event zooms, which makes a mouse wheel's notch a quarter. */
const NOTCH = 33.5
const PER_ZOOM = 150
/** A picture follows the wheel for as far as it turns, up to this much at once. */
const PER_PICTURE_ZOOM = 500
const PICTURE_NOTCH = 175

/**
 * Lets the wheel work on a drawing that fills the window; in the document the page keeps it. A board
 * is moved, and zoomed with Ctrl; a picture or a diagram is zoomed at once.
 */
export function followBoardWheel(
  canvas: HTMLElement,
  view: BoardView,
  alwaysZooms = false
): () => void {
  const onWheel = (event: WheelEvent): void => {
    // A pinch on a trackpad arrives as Ctrl and the wheel.
    const zooms = alwaysZooms || event.ctrlKey || event.metaKey
    event.preventDefault()
    event.stopPropagation()
    const x = getWheelDeltaPixels(event.deltaX, event.deltaMode)
    const y = getWheelDeltaPixels(event.deltaY, event.deltaMode)
    if (zooms) {
      const [most, perZoom] = alwaysZooms ? [PICTURE_NOTCH, PER_PICTURE_ZOOM] : [NOTCH, PER_ZOOM]
      const turned = Math.min(most, Math.max(-most, y))
      view.zoomAt(Math.exp(-turned / perZoom), { x: event.clientX, y: event.clientY })
    } else {
      view.panBy(event.shiftKey && x === 0 ? { x: -y, y: 0 } : { x: -x, y: -y })
    }
  }
  canvas.addEventListener('wheel', onWheel, { passive: false })
  return () => canvas.removeEventListener('wheel', onWheel)
}
