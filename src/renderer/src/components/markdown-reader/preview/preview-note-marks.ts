const NAME = 'markdown-reader-active-note'

/** Colors `ranges` without touching the document, until the returned function is called. */
export function markActiveNote(ranges: readonly Range[]): () => void {
  if (ranges.length === 0 || typeof Highlight === 'undefined') {
    return () => {}
  }
  const group = CSS.highlights.get(NAME) ?? new Highlight()
  for (const range of ranges) {
    group.add(range)
  }
  CSS.highlights.set(NAME, group)
  return () => {
    for (const range of ranges) {
      group.delete(range)
    }
  }
}
