import { useEffect, useRef, type RefObject } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

const ROW_HEIGHT = 28

/** The rows that are drawn. The virtualizer changes in place, which the compiler does not follow: it is read here only. */
export function usePanelRows({
  count,
  keyAt,
  active,
  initialTop
}: {
  count: number
  keyAt: (index: number) => string
  /** Kept on the screen when it changes; -1 when there is none. */
  active: number
  initialTop: number
}): {
  scroller: RefObject<HTMLDivElement | null>
  height: number
  drawn: { index: number; key: string; start: number }[]
} {
  const scroller = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    initialOffset: initialTop,
    overscan: 8,
    getItemKey: keyAt
  })
  useEffect(() => {
    if (active !== -1) {
      virtualizer.scrollToIndex(active, { align: 'auto' })
    }
  }, [active, virtualizer])
  return {
    scroller,
    height: virtualizer.getTotalSize(),
    drawn: virtualizer
      .getVirtualItems()
      .map(({ index, key, start }) => ({ index, key: String(key), start }))
  }
}
