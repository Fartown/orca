import { useEffect, useRef, type ReactNode } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'

const ROW_HEIGHT = 28

/** Where a list was scrolled to, kept while the panel is drawn again for another document. */
export type ListPlace = { top: number }

/** The rows of a side panel; only those on the screen are drawn, a repository can have thousands. */
export function PanelList<Row>({
  label,
  rows,
  keyOf,
  activeKey,
  place,
  children
}: {
  label: string
  rows: readonly Row[]
  keyOf: (row: Row) => string
  /** Kept on the screen when it changes. */
  activeKey: string | undefined
  place: ListPlace
  children: (row: Row) => ReactNode
}): React.JSX.Element {
  const scroller = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ROW_HEIGHT,
    initialOffset: place.top,
    overscan: 8,
    getItemKey: (index) => keyOf(rows[index]!)
  })
  const active = activeKey === undefined ? -1 : rows.findIndex((row) => keyOf(row) === activeKey)
  useEffect(() => {
    if (active !== -1) {
      virtualizer.scrollToIndex(active, { align: 'auto' })
    }
  }, [active, virtualizer])
  return (
    <div
      ref={scroller}
      className="markdown-reader-list scrollbar-editor"
      role="group"
      aria-label={label}
      onScroll={(event) => {
        place.top = event.currentTarget.scrollTop
      }}
    >
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map(({ index, key, start }) => (
          <div
            key={key}
            className="absolute left-0 top-0 w-full"
            style={{ transform: `translateY(${start}px)` }}
          >
            {children(rows[index]!)}
          </div>
        ))}
      </div>
    </div>
  )
}
