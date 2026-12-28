export const READING_WIDTHS = ['narrow', 'medium', 'wide'] as const
export type NamedWidth = (typeof READING_WIDTHS)[number]
/** One with a name, or any between the narrow and the wide one, in percent of the pane. */
export type ReadingWidth = NamedWidth | number
export const TEXT_SIZES = ['small', 'medium', 'large'] as const
export type TextSize = (typeof TEXT_SIZES)[number]
/** `auto`: beside the text when there is room for it. The other two are what the reader chose. */
export type PanelChoice = 'auto' | 'open' | 'closed'

/** One CJK character is as wide as the font size, so a width is a number of characters. */
export const READING_CHARACTERS: Record<NamedWidth, number> = {
  narrow: 48,
  medium: 64,
  wide: Infinity
}
/** In a large window the medium width is this much of it, up to so many characters. */
const MEDIUM_SHARE = 0.55
const MEDIUM_MOST = 96
const TEXT_SIZE_PX: Record<TextSize, number> = { small: 14, medium: 15, large: 17 }

/** Panels keep this far from the pane; what opens them is in that margin. */
const EDGE = 40
export const NOTES_PANEL_WIDTH = 280
const NAV_GAP = 32
/** The column between the text and the notes, where the bubbles are. */
const NOTES_GAP = 36
const COLLAPSED_START = 56
const COLLAPSED_END = 80
/**
 * Either side of a text that has too little room for that; what opens the panels is in the header then.
 * It holds a bubble, and beside that the scrollbar that macOS lays over the text.
 */
const SLIM_SIDE = 34
/** A width that is less than this much wider than the one before does not look like another. */
const STEP = 1.2

export const characterSize = (textSize: TextSize): number => TEXT_SIZE_PX[textSize]

export function readerFontSize(textSize: TextSize, zoomLevel: number): number {
  return Math.max(8, TEXT_SIZE_PX[textSize] + zoomLevel)
}

/** How wide the text is when nothing is in its way. */
export function idealReadingSize(width: ReadingWidth, fontSize: number, pane: number): number {
  if (typeof width === 'number') {
    return Math.max(READING_CHARACTERS.narrow * fontSize, Math.round((pane * width) / 100))
  }
  const size = READING_CHARACTERS[width] * fontSize
  return width === 'medium'
    ? Math.max(size, Math.min(MEDIUM_MOST * fontSize, Math.round(pane * MEDIUM_SHARE)))
    : size
}

/** With less than this for the text, a panel does not open beside it by itself. */
export function enoughForReading(width: ReadingWidth, fontSize: number, pane: number): number {
  if (typeof width === 'number') {
    return idealReadingSize(width, fontSize, pane)
  }
  const before = READING_WIDTHS[Math.max(0, READING_WIDTHS.indexOf(width) - 1)]!
  return idealReadingSize(before, fontSize, pane) * STEP
}

/** What the slider goes through, and where it is, in percent of the pane. */
export type ReadingWidthRange = { least: number; most: number; now: number }

/** Null in a pane that is too small for more than one width. */
export function readingWidthRange(
  width: ReadingWidth,
  { pane, fontSize, size }: { pane: number; fontSize: number; size: number }
): ReadingWidthRange | null {
  const percent = (pixels: number): number => Math.round((pixels / pane) * 100)
  const least = percent(READING_CHARACTERS.narrow * fontSize)
  const most = percent(pane - COLLAPSED_START - COLLAPSED_END)
  // One with a name can have less room than it would take, and is dragged on from what it has.
  const now = typeof width === 'number' ? width : percent(size)
  return most > least ? { least, most, now: Math.min(most, Math.max(least, now)) } : null
}

export type ReadingLayout = {
  /** Where the text starts, and how wide it is. */
  left: number
  size: number
  navDocked: boolean
  notesDocked: boolean
  /** Whether opening that side alone puts it beside the text rather than over it. */
  navFits: boolean
  notesFit: boolean
  bothFit: boolean
  /** The pane is too narrow for buttons beside the text. */
  isSlim: boolean
}

export function readingLayout({
  pane,
  width,
  fontSize,
  navWidth,
  hasNav,
  hasNotes,
  hasOpenNotes,
  hasHeader,
  nav,
  notes
}: {
  pane: number
  width: ReadingWidth
  fontSize: number
  navWidth: number
  hasNav: boolean
  hasNotes: boolean
  /** Without any the panel only opens when it is asked for. */
  hasOpenNotes: boolean
  /** Whether a header is there to take the buttons. */
  hasHeader: boolean
  nav: PanelChoice
  notes: PanelChoice
}): ReadingLayout {
  const opensNotes = notes === 'auto' && hasOpenNotes
  const ideal = idealReadingSize(width, fontSize, pane)
  const least = READING_CHARACTERS.narrow * fontSize
  const navSide = EDGE + navWidth + NAV_GAP
  const notesSide = NOTES_GAP + NOTES_PANEL_WIDTH + EDGE
  const startOf = (docked: boolean): number => (docked ? navSide : COLLAPSED_START)
  const endOf = (docked: boolean): number =>
    docked ? notesSide : hasNotes ? COLLAPSED_END : COLLAPSED_START
  const roomFor = (navDocked: boolean, notesDocked: boolean): number =>
    Math.max(0, pane - startOf(navDocked) - endOf(notesDocked))

  if (hasHeader && roomFor(false, false) < least) {
    // No wider than the narrow text, so that it does not jump where the buttons go away.
    const size = Math.max(0, Math.min(least, pane - 2 * SLIM_SIDE))
    return {
      size,
      left: Math.floor((pane - size) / 2),
      navDocked: false,
      notesDocked: false,
      navFits: false,
      notesFit: false,
      bothFit: false,
      isSlim: true
    }
  }

  const placed = (): Omit<ReadingLayout, 'left' | 'bothFit' | 'isSlim'> => {
    if (width === 'narrow') {
      // The narrow text stays in the middle, whatever is opened beside it.
      const size = Math.min(ideal, roomFor(false, false))
      const side = Math.floor((pane - size) / 2)
      const navFits = hasNav && side >= navSide
      const notesFit = hasNotes && side >= notesSide
      return {
        size,
        navFits,
        notesFit,
        navDocked: navFits && nav !== 'closed',
        notesDocked: notesFit && (notes === 'open' || opensNotes)
      }
    }
    const enough = enoughForReading(width, fontSize, pane)
    const navFits = hasNav && roomFor(true, false) >= least
    const notesFit = hasNotes && roomFor(false, true) >= least
    const isNavChosen = navFits && nav === 'open'
    const areNotesChosen = notesFit && notes === 'open' && roomFor(isNavChosen, true) >= least
    const navDocked =
      isNavChosen || (hasNav && nav === 'auto' && roomFor(true, areNotesChosen) >= enough)
    // Not by itself once the other side is closed: a button moves only its own side.
    const notesDocked =
      areNotesChosen || (hasNotes && opensNotes && roomFor(hasNav, true) >= enough)
    return {
      navFits,
      notesFit,
      navDocked,
      notesDocked,
      size: Math.min(ideal, roomFor(navDocked, notesDocked))
    }
  }

  const layout = placed()
  const { size, navDocked, notesDocked } = layout
  const start = startOf(navDocked)
  const end = pane - endOf(notesDocked) - size
  return {
    ...layout,
    // In the middle of the pane, unless a panel is in the way.
    left: Math.max(start, Math.min(Math.floor((pane - size) / 2), end)),
    bothFit: width === 'narrow' || roomFor(true, true) >= least,
    isSlim: false
  }
}
