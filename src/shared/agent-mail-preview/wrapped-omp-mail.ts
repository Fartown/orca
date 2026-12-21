import type { TerminalCursorContext } from '../terminal/input/terminal-composer-draft'

export const MAIL_PREVIEW_PREFIX = '✉ '

// Wide text can wrap again inside an OMP band row and leave the caret above the final draft row.
export function readWrappedOmpMail(context: TerminalCursorContext): string | null {
  const { rows, rowsWrapped, rowsBelow, rowsBelowWrapped } = context
  if (!rowsWrapped?.includes(true)) {
    return null
  }
  const start = rows.findLastIndex((line) => line.startsWith('╰─ '))
  if (start === -1 || !rowsWrapped.includes(true, start + 1)) {
    return null
  }
  const lines = [rows[start]!.slice(3)]
  for (let i = start + 1; i < rows.length + rowsBelow.length; i++) {
    const below = i - rows.length
    const line = below < 0 ? rows[i]! : rowsBelow[below]!
    const wrapped = below < 0 ? rowsWrapped[i] : rowsBelowWrapped?.[below]
    if (wrapped) {
      lines[lines.length - 1] += line
    } else if (line === '' || line.startsWith('   ')) {
      lines.push(line.slice(3))
    } else if (below < 0) {
      return null
    } else {
      break
    }
  }
  const draft = lines.join('\n').trim()
  return draft.startsWith(`${MAIL_PREVIEW_PREFIX}【`) ? draft : null
}
