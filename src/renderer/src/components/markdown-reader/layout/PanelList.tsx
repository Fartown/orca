import type { ReactNode } from 'react'
import { usePanelRows } from './use-panel-rows'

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
  const { scroller, height, drawn } = usePanelRows({
    count: rows.length,
    keyAt: (index) => keyOf(rows[index]!),
    active: activeKey === undefined ? -1 : rows.findIndex((row) => keyOf(row) === activeKey),
    initialTop: place.top
  })
  return (
    <div
      ref={scroller}
      className="markdown-reader-list scrollbar-editor"
      role="group"
      aria-label={label}
      onScroll={(event) => keepTop(place, event.currentTarget.scrollTop)}
    >
      <div className="relative w-full" style={{ height }}>
        {drawn.map(({ index, key, start }) => (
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
