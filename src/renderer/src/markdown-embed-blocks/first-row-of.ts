/** As in reader-typography.css: the row at the top of a frame, which has its tools. */
const TOOLS_ROW = 44
const ROW = 28

/** Where what stands beside `element` is level with it: the tools in its frame, if it starts with one. */
export function firstRowOf(element: Element): DOMRect {
  const box = element.getBoundingClientRect()
  const framed = '[data-board-block], [data-page-block]'
  const frame = element.matches(framed) ? element : element.querySelector(framed)
  const top = frame ? frame.getBoundingClientRect().top : Infinity
  return frame && box.height > 0 && top - box.top < 2
    ? new DOMRect(box.left, top + frame.clientTop + (TOOLS_ROW - ROW) / 2, box.width, ROW)
    : box
}
