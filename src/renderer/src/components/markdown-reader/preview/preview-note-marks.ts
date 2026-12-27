/** Colors `ranges` without touching the document, until the returned function is called. */
function mark(name: string, ranges: readonly Range[]): () => void {
  if (ranges.length === 0 || typeof Highlight === 'undefined') {
    return () => {}
  }
  const group = CSS.highlights.get(name) ?? new Highlight()
  for (const range of ranges) {
    group.add(range)
  }
  CSS.highlights.set(name, group)
  return () => {
    for (const range of ranges) {
      group.delete(range)
    }
  }
}

export const markActiveNote = (ranges: readonly Range[]): (() => void) =>
  mark('markdown-reader-active-note', ranges)

/** The words a note is being written on: the box takes the selection away from them. */
export const markWrittenOn = (range: Range): (() => void) =>
  mark('markdown-reader-written-on', [range])
