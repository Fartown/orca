import type { Element, Nodes, Root } from 'hast'

const BLOCKS = new Set(['br', 'div', 'li', 'p', 'pre', 'table', 'tr'])
/** The first of the square letters, which are Chinese, Japanese and Korean ones. */
const FIRST_SQUARE = '\u2e80'

const LEAST = 2
const SHORT = 10
const LONG = 16
const UNBROKEN = 14
/** On paper a longer part may be broken anywhere; a number or a word may not. */
const WORD = 6
/** More than any cell asks for, so the rest of a long text need not be read. */
const ENOUGH = 200

/** About how wide a line is, and the longest part of it that does not wrap, in square letters. */
function measureLine(line: string): { width: number; unbroken: number } {
  let width = 0
  let part = 0
  let unbroken = 0
  for (const letter of line) {
    const isSquare = letter >= FIRST_SQUARE
    const size = isSquare ? 1 : letter >= 'A' && letter <= 'Z' ? 0.7 : 0.6
    width += size
    part = isSquare || letter === ' ' || letter === '-' || letter === '?' ? 0 : part + size
    unbroken = Math.max(unbroken, part)
  }
  return { width, unbroken }
}

/**
 * How narrow a cell may get, in `em`: a short text stays on one line, and the longer a text is, the
 * longer its lines, so that it does not become a tower. The table scrolls when there is less room.
 */
export function cellRoom(text: string, isHeading: boolean): string {
  let room = LEAST
  let longest = 0
  for (const line of text.slice(0, ENOUGH).split('\n')) {
    const { width, unbroken } = measureLine(line.trim())
    const least = isHeading
      ? Math.min(width, UNBROKEN)
      : width <= SHORT
        ? width
        : Math.min(Math.max(Math.sqrt(width * 3.5), SHORT), LONG)
    room = Math.max(room, least, Math.min(unbroken, UNBROKEN))
    longest = Math.max(longest, unbroken)
  }
  return `--cell-room:${room.toFixed(1)}em${longest > WORD ? ';--cell-wrap:anywhere' : ''}`
}

function textOf(node: Nodes): string {
  if (node.type === 'text') {
    return node.value
  }
  const text = 'children' in node ? node.children.map(textOf).join('') : ''
  return node.type === 'element' && BLOCKS.has(node.tagName) ? `\n${text}\n` : text
}

const isCell = (node: Nodes): node is Element =>
  node.type === 'element' && (node.tagName === 'td' || node.tagName === 'th')

/** Notes on every cell of a table how much room its text needs. */
export function rehypeCellRoom(): (tree: Root) => void {
  const visit = (node: Nodes): void => {
    if (isCell(node) && !(Number(node.properties.colSpan) > 1)) {
      const { style } = node.properties
      const room = cellRoom(textOf(node), node.tagName === 'th')
      node.properties.style = typeof style === 'string' && style ? `${style};${room}` : room
    }
    if ('children' in node) {
      node.children.forEach(visit)
    }
  }
  return visit
}
