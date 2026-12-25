import { useRef, type PointerEvent } from 'react'

const FAR = 90
const FAST = 0.5
const A_DRAG = 24

type Handlers = Record<
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel',
  (event: PointerEvent<HTMLElement>) => void
>

/** Lets the sheet that the handle is directly in be pulled down to close it. */
export function useDragToClose(onClose: () => void): Handlers {
  const start = useRef<{ y: number; time: number } | null>(null)
  const finish = (event: PointerEvent<HTMLElement>): void => {
    const from = start.current
    const style = event.currentTarget.parentElement?.style
    if (!from || !style) {
      return
    }
    start.current = null
    style.translate = ''
    style.transitionDuration = ''
    const moved = event.clientY - from.y
    const speed = moved / Math.max(1, event.timeStamp - from.time)
    if (moved > FAR || (moved > A_DRAG && speed > FAST)) {
      onClose()
    }
  }
  return {
    onPointerDown: (event) => {
      if (event.target instanceof Element && event.target.closest('button')) {
        return
      }
      event.currentTarget.setPointerCapture(event.pointerId)
      start.current = { y: event.clientY, time: event.timeStamp }
    },
    onPointerMove: (event) => {
      const style = event.currentTarget.parentElement?.style
      if (start.current && style) {
        style.transitionDuration = '0s'
        style.translate = `0 ${Math.max(0, event.clientY - start.current.y)}px`
      }
    },
    onPointerUp: finish,
    onPointerCancel: finish
  }
}
