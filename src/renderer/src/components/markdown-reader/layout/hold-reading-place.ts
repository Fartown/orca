import { scrollerTop } from './scroller-box'

const blocksOf = (body: HTMLElement): HTMLCollection =>
  body.querySelector('.ProseMirror')?.children ?? body.children

/** Runs `change`, which makes the text wider or narrower, with what is at the top of the window still there after it. */
export function holdReadingPlace(
  view: { scroller: HTMLElement; body: HTMLElement; isLong: boolean } | null,
  change: () => void
): void {
  // Rows of a long document keep their own place.
  if (!view || view.isLong || view.scroller.scrollTop === 0) {
    change()
    return
  }
  const { scroller, body } = view
  const top = scrollerTop(scroller)
  const block = Array.from(blocksOf(body)).find(
    (candidate) => candidate.getBoundingClientRect().bottom > top
  )
  if (!block) {
    change()
    return
  }
  const before = block.getBoundingClientRect()
  const read = before.height > 0 ? Math.max(0, (top - before.top) / before.height) : 0
  const above = Math.max(0, before.top - top)
  change()
  const after = block.getBoundingClientRect()
  const moved = after.top + after.height * read - above - top
  if (Math.abs(moved) > 1) {
    scroller.scrollTop += moved
  }
}
