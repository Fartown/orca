import { useRef, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { readPrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { CLOSING, OPENING, playMove } from '../picture-move'

/** Opens the board from its place in the text to the whole window, and takes it back there. */
export function useBoardOpening(
  {
    surface,
    canvasRef,
    layerRef,
    tools,
    drawn
  }: {
    surface: HTMLElement | null
    canvasRef: RefObject<HTMLElement | null>
    layerRef: RefObject<HTMLElement | null>
    /** Beside its place in the text. */
    tools: HTMLElement
    drawn: object | null
  },
  fill: (fills: boolean) => void
): { open: () => void; close: () => void } {
  const isClosing = useRef(false)
  const moving = () => {
    const [canvas, layer] = [canvasRef.current, layerRef.current]
    const place = tools.parentElement?.querySelector('svg')
    return surface && canvas && layer && place && drawn && !readPrefersReducedMotion()
      ? { place, parts: { surface, canvas, layer } }
      : null
  }
  const open = (): void => {
    flushSync(() => fill(true))
    const move = moving()
    if (move) {
      void playMove(OPENING, move.place, move.parts)
    }
  }
  const close = (): void => {
    const move = moving()
    if (isClosing.current || !move) {
      fill(false)
      return
    }
    isClosing.current = true
    const { surface: around } = move.parts
    // The text below it can be used already.
    around.style.setProperty('pointer-events', 'none')
    void playMove(CLOSING, move.place, move.parts).finally(() => {
      flushSync(() => fill(false))
      around.getAnimations({ subtree: true }).forEach((animation) => animation.cancel())
      around.style.removeProperty('pointer-events')
      isClosing.current = false
    })
  }
  return { open, close }
}
