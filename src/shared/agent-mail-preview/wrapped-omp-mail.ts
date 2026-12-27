import type { TerminalCursorContext } from '../terminal/input/terminal-composer-draft'

const RAIL = '▎ '

function inComposer(row: string): boolean {
  return (
    !row ||
    row.startsWith('   ') ||
    row.startsWith(RAIL) ||
    row.startsWith('│') ||
    row.startsWith('╰─ ')
  )
}

// Ignore soft wraps in the transcript above the editor.
function hasWrappedOmpRows(context: TerminalCursorContext): boolean {
  const { rows, rowsWrapped, rowsBelow, rowsBelowWrapped } = context
  if (!rowsWrapped?.includes(true) && !rowsBelowWrapped?.includes(true)) {
    return false
  }
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rowsWrapped?.[i]) {
      return true
    }
    if (!inComposer(rows[i]!)) {
      break
    }
  }
  for (let i = 0; i < rowsBelow.length; i++) {
    if (rowsBelowWrapped?.[i]) {
      return true
    }
    if (!inComposer(rowsBelow[i]!)) {
      break
    }
  }
  return false
}

// Wide text can wrap again inside an OMP row and leave the caret above the final draft row.
export function restoreOmpMailRows(context: TerminalCursorContext) {
  const { rows, rowsWrapped, rowsBelow, rowsBelowWrapped } = context
  const wrapped = hasWrappedOmpRows(context)
  if (!wrapped && !rows.at(-1)?.startsWith(RAIL)) {
    return null
  }
  const above: string[] = []
  const below: string[] = []
  let current = above
  for (let i = 0; i < rows.length + rowsBelow.length; i++) {
    const next = i - rows.length
    const line = next < 0 ? rows[i]! : rowsBelow[next]!
    const continuation = next < 0 ? rowsWrapped?.[i] : rowsBelowWrapped?.[next]
    if (continuation && current.length) {
      current[current.length - 1] += line
    } else {
      current = next < 0 ? above : below
      current.push(line)
    }
  }
  const cursor = above.at(-1) ?? ''
  if (cursor.startsWith(RAIL)) {
    const first = above.findLastIndex((line) => !line.startsWith(RAIL)) + 1
    const end = below.findIndex((line) => !line.startsWith(RAIL))
    const lines = above.slice(first).concat(below.slice(0, end === -1 ? below.length : end))
    // The idle rail paints its suggestion to the right of the caret.
    if (lines.length === 1 && !wrapped) {
      return context.beforeCursor.slice(RAIL.length).trim()
    }
    return lines
      .map((line) => line.slice(RAIL.length).trim())
      .join('\n')
      .trim()
  }
  return { rows: above, rowsBelow: below }
}
