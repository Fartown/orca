import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { VirtualizedList } from '@/components/ui/virtualized-list'

/** The active row is kept this far from the edges, where the list fades out. */
const FROM_EDGE = 32

/** Where a list was scrolled to, kept while the panel is drawn again for another document. */
export type ListPlace = { top: number }

function keepTop(place: ListPlace, top: number): void {
  place.top = top
}

/** The rows of a side panel; only those on the screen are drawn, a repository can have thousands. */
export function PanelList<Row>({
  label,
  rows,
  rowHeight,
  keyOf,
  activeKey,
  place,
  above,
  children
}: {
  label: string
  rows: readonly Row[]
  /** With the space below it. */
  rowHeight: number
  keyOf: (row: Row) => string
  /** Kept on the screen when it changes. */
  activeKey: string | undefined
  /** Without one the list starts with the active row in its middle. */
  place?: ListPlace
  /** Scrolls with the rows. */
  above?: ReactNode
  children: (row: Row) => ReactNode
}): React.JSX.Element {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const isStarted = useRef(place !== undefined)
  const revealed = useRef<string | undefined>(undefined)
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      if (element && place) {
        element.scrollTop = place.top
      }
      setScroller(element)
    },
    [place]
  )
  const at = activeKey === undefined ? -1 : rows.findIndex((row) => keyOf(row) === activeKey)
  useLayoutEffect(() => {
    // Folding a row is no reason to go back to the active one.
    if (!scroller || !list.current || at === -1 || revealed.current === activeKey) {
      return
    }
    revealed.current = activeKey
    const top = list.current.offsetTop + at * rowHeight
    const height = scroller.clientHeight
    if (!isStarted.current) {
      isStarted.current = true
      scroller.scrollTo({ top: top - (height - rowHeight) / 2 })
    } else if (top - FROM_EDGE < scroller.scrollTop) {
      scroller.scrollTo({ top: top - FROM_EDGE })
    } else if (top + rowHeight + FROM_EDGE > scroller.scrollTop + height) {
      scroller.scrollTo({ top: top + rowHeight + FROM_EDGE - height })
    }
  }, [scroller, activeKey, at, rowHeight])
  return (
    <div
      ref={attach}
      className="markdown-reader-list"
      role="group"
      aria-label={label}
      onScroll={(event) => place && keepTop(place, event.currentTarget.scrollTop)}
    >
      {above}
      {/* As high as its rows from the start, so that it can be scrolled to where it was. */}
      <div ref={list} style={{ height: rows.length * rowHeight }}>
        <VirtualizedList
          rows={rows}
          getRowKey={keyOf}
          renderRow={children}
          scrollElement={scroller}
          estimateRowHeightPx={rowHeight}
          minimumRows={0}
          fixedRowHeight
        />
      </div>
    </div>
  )
}
