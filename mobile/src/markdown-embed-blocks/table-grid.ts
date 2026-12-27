/** Where a cell of a table is, from 0 on, and how many rows and columns of it the cell covers. */
export type CellPlace = { row: number; column: number; rowSpan: number; columnSpan: number }

type WrittenCell = { rowSpan: number; columnSpan: number }

type Grid<T> = {
  rows: number
  /** Of each column. */
  widths: number[]
  cells: (CellPlace & { cell: T | null })[]
}

/** Nothing that stands for more than one column stands for one past this. */
export const MOST_COLUMNS = 1000
/** No table in a document has as many places as this; in a larger one, empty ones have no cell. */
const MOST_PLACES = 5000

/** How many of `starts` come before a place, which is where that place is once the others are gone. */
function placesLeft(starts: ReadonlySet<number>): number[] {
  const before = [0]
  let left = starts.size
  for (let place = 0; left > 0; place += 1) {
    const isStart = starts.has(place)
    left -= isStart ? 1 : 0
    before.push(before[place]! + (isStart ? 1 : 0))
  }
  return before
}

/**
 * Puts the cells where a browser does, but none over another and none out of the table. Rows and
 * columns that no cell starts in would not be seen, so they are left out; a place that no cell
 * covers has a cell of null. `widths` are those of the columns as written, 0 for one that is not.
 */
export function placeCells<T extends WrittenCell>(
  rows: readonly (readonly T[])[],
  widths: readonly number[]
): Grid<T> {
  const takenUntil: number[] = []
  const isFree = (row: number, column: number): boolean => (takenUntil[column] ?? 0) <= row
  const written = rows.flatMap((cells, row) => {
    let column = 0
    return cells.map((cell) => {
      while (!isFree(row, column)) {
        column += 1
      }
      const start = column
      const end = Math.min(start + cell.columnSpan, MOST_COLUMNS)
      const rowEnd = row + cell.rowSpan
      do {
        takenUntil[column] = rowEnd
        column += 1
      } while (column < end && isFree(row, column))
      return { cell, row, rowEnd, column: start, columnEnd: column }
    })
  })
  const rowsLeft = placesLeft(new Set(written.map(({ row }) => row)))
  const columnsLeft = placesLeft(new Set(written.map(({ column }) => column)))
  const count = { rows: rowsLeft.at(-1)!, columns: columnsLeft.at(-1)! }
  const widthsLeft = Array<number>(count.columns).fill(0)
  // What covers a column that is left out starts before it, and is as wide as both.
  widths.slice(0, takenUntil.length).forEach((width, column) => {
    widthsLeft[(columnsLeft[column + 1] ?? count.columns) - 1]! += width
  })
  const placed = written.map(({ cell, ...from }) => {
    const [row, column] = [rowsLeft[from.row]!, columnsLeft[from.column]!]
    const rowSpan = (rowsLeft[from.rowEnd] ?? count.rows) - row
    const columnSpan = (columnsLeft[from.columnEnd] ?? count.columns) - column
    return { cell, row, column, rowSpan, columnSpan }
  })
  if (count.rows * count.columns > MOST_PLACES) {
    return { rows: count.rows, widths: widthsLeft, cells: placed }
  }
  const cells: Grid<T>['cells'] = []
  const coveredUntil = widthsLeft.map(() => 0)
  let next = 0
  for (let row = 0; row < count.rows; row += 1) {
    for (let column = 0; column < count.columns; column += 1) {
      const found = placed[next]
      if (found?.row === row && found.column === column) {
        next += 1
        cells.push(found)
        coveredUntil.fill(row + found.rowSpan, column, column + found.columnSpan)
      } else if (coveredUntil[column]! <= row) {
        cells.push({ cell: null, row, column, rowSpan: 1, columnSpan: 1 })
      }
    }
  }
  return { rows: count.rows, widths: widthsLeft, cells }
}
