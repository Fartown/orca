import { useCallback, useState, type ReactNode } from 'react'
import { VirtualizedList } from '@/components/ui/virtualized-list'

const ROW_HEIGHT = 28

/** Where a list was scrolled to, kept while the panel is drawn again for another document. */
export type ListPlace = { top: number }

function keepTop(place: ListPlace, top: number): void {
  place.top = top
}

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
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null)
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) {
        element.scrollTop = place.top
      }
      setScroller(element)
    },
    [place]
  )
  return (
    <div
      ref={attach}
      className="markdown-reader-list scrollbar-editor"
      role="group"
      aria-label={label}
      onScroll={(event) => keepTop(place, event.currentTarget.scrollTop)}
    >
      {/* As high as its rows from the start, so that it can be scrolled to where it was. */}
      <div style={{ height: rows.length * ROW_HEIGHT }}>
        <VirtualizedList
          rows={rows}
          getRowKey={keyOf}
          renderRow={children}
          scrollElement={scroller}
          activeRowKey={activeKey}
          estimateRowHeightPx={ROW_HEIGHT}
          minimumRows={0}
          fixedRowHeight
        />
      </div>
    </div>
  )
}
