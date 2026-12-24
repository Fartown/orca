import { getWheelDeltaPixels } from '@/components/editor/viewer-viewport/image-viewer-zoom'
import type { BoardView } from '../../../../shared/markdown-embed-blocks/board/board-view'

/** The most one wheel event zooms, which makes a mouse wheel's notch a quarter. */
const NOTCH = 33.5
const PER_ZOOM = 150

/** Moves a drawing with the wheel; in the document the page keeps it, unless it zooms. */
export function followBoardWheel(canvas: HTMLElement, view: BoardView): () => void {
  const onWheel = (event: WheelEvent): void => {
    // A pinch on a trackpad arrives as Ctrl and the wheel.
    const zooms = event.ctrlKey || event.metaKey
    if (!zooms && !view.fillsWindow()) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    const x = getWheelDeltaPixels(event.deltaX, event.deltaMode)
    const y = getWheelDeltaPixels(event.deltaY, event.deltaMode)
    if (zooms) {
      const turned = Math.min(NOTCH, Math.max(-NOTCH, y))
      view.zoomAt(Math.exp(-turned / PER_ZOOM), { x: event.clientX, y: event.clientY })
    } else {
      view.panBy(event.shiftKey && x === 0 ? { x: -y, y: 0 } : { x: -x, y: -y })
    }
  }
  canvas.addEventListener('wheel', onWheel, { passive: false })
  return () => canvas.removeEventListener('wheel', onWheel)
}
