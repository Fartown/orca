type Note = { host: HTMLElement; block: HTMLElement }

const LIST = 'orca-notes-beside'
/** Between two notes. */
const ROOM = 8

const controlsOf = (block: Element): Element =>
  block.querySelector(':scope > .markdown-annotation-controls') ?? block

function listOf(around: Element): Element {
  const controls = controlsOf(around)
  const known = controls.querySelector(`:scope > .${LIST}`)
  if (known) {
    return known
  }
  const list = document.createElement('div')
  list.className = LIST
  controls.append(list)
  return list
}

/** Where a note is on a page too narrow for notes beside the text: below its block, or its table. */
function placeBelow({ block }: Note): Element {
  const table = block.parentElement?.closest('[data-notes-beside="table"]')
  return table ? listOf(table) : controlsOf(block)
}

/** The notes on the blocks in one table, or in one set of columns. */
class NotesBeside {
  private readonly notes = new Set<Note>()
  private readonly sizes = new ResizeObserver(() => this.arrange())

  constructor(private readonly around: Element) {}

  add(note: Note): () => void {
    this.notes.add(note)
    this.sizes.observe(note.host)
    this.sizes.observe(this.around.firstElementChild ?? this.around)
    this.arrange()
    return () => {
      this.notes.delete(note)
      this.sizes.unobserve(note.host)
      const list = note.host.parentElement
      note.host.remove()
      if (list?.className === LIST && list.childElementCount === 0) {
        list.remove()
      }
      if (this.notes.size === 0) {
        this.sizes.disconnect()
      }
    }
  }

  /** Each is level with its block, or right below the one before it. */
  private arrange(): void {
    const isBeside = getComputedStyle(this.around).display === 'grid'
    for (const note of this.notes) {
      const place = isBeside ? listOf(this.around) : placeBelow(note)
      if (note.host.parentElement !== place) {
        note.host.style.marginTop = ''
        place.append(note.host)
      }
    }
    if (!isBeside) {
      return
    }
    const list = listOf(this.around)
    const placed = Array.from(this.notes, ({ host, block }) => ({
      host,
      block,
      top: block.getBoundingClientRect().top,
      height: host.offsetHeight
    })).sort(
      (a, b) =>
        a.top - b.top ||
        (a.block.compareDocumentPosition(b.block) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
    )
    const start = controlsOf(this.around).getBoundingClientRect().top
    let end = list.getBoundingClientRect().top
    placed.forEach(({ host, top, height }, order) => {
      const at = Math.max(top, end > start + 1 ? end + ROOM : end)
      host.style.order = String(order)
      host.style.marginTop = `${at - end}px`
      end = at + height
    })
  }
}

const known = new WeakMap<Element, NotesBeside>()

/** Keeps `host` on the right of all that is around `block`, the outermost table or columns. */
export function putNotesBeside(host: HTMLElement, block: HTMLElement): () => void {
  let around: Element = block
  for (
    let next = block.parentElement?.closest('[data-notes-beside]');
    next;
    next = next.parentElement?.closest('[data-notes-beside]')
  ) {
    around = next
  }
  const notes = known.get(around) ?? new NotesBeside(around)
  known.set(around, notes)
  return notes.add({ host, block })
}
