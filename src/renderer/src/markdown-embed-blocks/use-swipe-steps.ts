import { useEffect, useEffectEvent } from 'react'
import type { PanZoomSize } from '../../../shared/document-preview/pan-zoom-view'
import type { BoardView } from '../../../shared/markdown-embed-blocks/board/board-view'
import type { PictureSteps } from './picture-steps'

const FAR_ENOUGH = 48

/** One finger across a picture that has no more of it to either side goes to the one before or after. */
export function useSwipeSteps(
  canvas: HTMLElement | null,
  view: BoardView | null,
  size: PanZoomSize,
  steps: PictureSteps | null
): void {
  const onSwipe = useEffectEvent((by: -1 | 1) => {
    if (steps?.canGo(by)) {
      steps.go(by)
    }
  })
  useEffect(() => {
    if (!canvas || !view) {
      return
    }
    const listeners = new AbortController()
    const { signal } = listeners
    let start: { id: number; x: number; y: number } | null = null
    const onDown = (event: PointerEvent): void => {
      const isWhole = size.width * view.placement().scale <= canvas.clientWidth + 1
      start =
        event.pointerType === 'touch' && event.isPrimary && isWhole
          ? { id: event.pointerId, x: event.clientX, y: event.clientY }
          : null
    }
    const onUp = (event: PointerEvent): void => {
      if (start?.id !== event.pointerId) {
        return
      }
      const [x, y] = [event.clientX - start.x, event.clientY - start.y]
      start = null
      if (Math.abs(x) > FAR_ENOUGH && Math.abs(x) > Math.abs(y) * 1.5) {
        onSwipe(x > 0 ? -1 : 1)
      }
    }
    canvas.addEventListener('pointerdown', onDown, { signal })
    canvas.addEventListener('pointerup', onUp, { signal })
    canvas.addEventListener('pointercancel', () => (start = null), { signal })
    return () => listeners.abort()
  }, [canvas, size, view])
}
