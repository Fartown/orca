/** The text of a drawing that `range` is in. */
export const drawnTextOf = (range: Range): SVGTextElement | null =>
  range.startContainer.parentElement?.closest('text') ?? null

/** Which of the characters that are drawn is at `offset` of `node`: blanks may be drawn as one, or not at all. */
function drawnIndex(text: SVGTextElement, node: Node, offset: number): number {
  const before = document.createRange()
  before.selectNodeContents(text)
  before.setEnd(node, offset)
  const written = before.toString()
  return text.getNumberOfChars() === text.textContent.length
    ? written.length
    : written.replace(/\s+/g, ' ').trimStart().length
}

/** One box for each line of the words, in the units of the drawing. Safari misplaces the boxes of a range there. */
export function drawnBoxes(text: SVGTextElement, range: Range): DOMRect[] {
  const from = drawnIndex(text, range.startContainer, range.startOffset)
  const to = drawnIndex(text, range.endContainer, range.endOffset)
  const lines: DOMRect[] = []
  for (let index = from; index < Math.min(to, text.getNumberOfChars()); index++) {
    const { x, y, width, height } = text.getExtentOfChar(index)
    const last = lines.at(-1)
    if (last && Math.abs(last.y - y) < height / 2) {
      const left = Math.min(last.x, x)
      const right = Math.max(last.right, x + width)
      lines[lines.length - 1] = new DOMRect(left, last.y, right - left, last.height)
    } else {
      lines.push(new DOMRect(x, y, width, height))
    }
  }
  return lines
}

/** Where the words are in the window. */
export function shownRect(range: Range): DOMRect {
  const text = drawnTextOf(range)
  const box = text && drawnBoxes(text, range)[0]
  if (!text || !box) {
    return range.getBoundingClientRect()
  }
  const [whole, shown] = [text.getBBox(), text.getBoundingClientRect()]
  const [across, down] = [shown.width / whole.width, shown.height / whole.height]
  return new DOMRect(
    shown.x + (box.x - whole.x) * across,
    shown.y + (box.y - whole.y) * down,
    box.width * across,
    box.height * down
  )
}
