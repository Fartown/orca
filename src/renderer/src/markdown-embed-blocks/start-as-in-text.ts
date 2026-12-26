import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import type { BoardView } from '../../../shared/markdown-embed-blocks/board/board-view'

/** The whole of it, but one that would then be far smaller than in the text starts as large, at its top. */
export function startAsInText(
  view: BoardView,
  canvas: HTMLElement,
  size: PanZoomSize,
  inText: Element
): void {
  const scale = inText.getBoundingClientRect().width / size.width
  if (scale > 0 && view.placement().scale < scale * 0.75) {
    const margin = view.margin()
    const sideways = inText.closest('[data-board-scroll]')?.scrollLeft ?? 0
    view.centerOn(
      {
        x: (sideways + canvas.clientWidth / 2 - margin) / scale,
        y: (canvas.clientHeight / 2 - margin) / scale
      },
      scale
    )
  }
}

/** What a double click does: details of what is shown whole, or all of it again. */
export function toggleDetail(
  view: BoardView,
  isDrawing: boolean,
  { clientX: x, clientY: y }: { clientX: number; clientY: number }
): void {
  const { scale } = view.placement()
  const whole = view.fitScale()
  if (scale > whole * 1.05) {
    view.fit()
    return
  }
  const closer = whole * 1.5
  const detail = isDrawing ? Math.max(1, closer) : whole < 0.999 ? 1 : closer
  view.zoomAt(detail / scale, { x, y })
}
