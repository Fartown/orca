import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

/** Bubbles from a page block the pointer is over, as `pointermove` would if the document saw it. */
export const BLOCK_POINTED_EVENT = 'orca-block-pointed'

declare global {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- merges with the DOM's own
  interface HTMLElementEventMap {
    [BLOCK_POINTED_EVENT]: PointerEvent
  }
}

/** Long enough for the pointer to cross from the page to the controls above it. */
const LEAVE_MS = 200

/**
 * Whether the pointer is over a frame inside `ref`. The document sees nothing of a pointer over a
 * frame, so the page in it says when one comes; it goes when the page says so or it shows up elsewhere.
 */
export function usePointedBlock(
  ref: RefObject<Element | null>
): [pointed: boolean, onPointer: (over: boolean) => void] {
  const [pointed, setPointed] = useState(false)
  const leaving = useRef<number | undefined>(undefined)
  const onPointer = useCallback(
    (over: boolean) => {
      window.clearTimeout(leaving.current)
      if (over) {
        setPointed(true)
        ref.current?.dispatchEvent(new PointerEvent(BLOCK_POINTED_EVENT, { bubbles: true }))
      } else {
        leaving.current = window.setTimeout(() => setPointed(false), LEAVE_MS)
      }
    },
    [ref]
  )
  useEffect(() => () => window.clearTimeout(leaving.current), [])
  useEffect(() => {
    if (!pointed) {
      return
    }
    const onMove = (event: PointerEvent): void => {
      if (!(event.target instanceof Node && ref.current?.contains(event.target))) {
        onPointer(false)
      }
    }
    document.addEventListener('pointermove', onMove, { passive: true })
    return () => document.removeEventListener('pointermove', onMove)
  }, [onPointer, pointed, ref])
  return [pointed, onPointer]
}
