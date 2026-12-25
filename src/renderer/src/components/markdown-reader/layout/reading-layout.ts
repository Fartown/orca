export const READING_WIDTHS = ['narrow', 'medium', 'wide'] as const
export type ReadingWidth = (typeof READING_WIDTHS)[number]
export const TEXT_SIZES = ['small', 'medium', 'large'] as const
export type TextSize = (typeof TEXT_SIZES)[number]
/** `auto`: beside the text when there is room for it. The other two are what the reader chose. */
export type PanelChoice = 'auto' | 'open' | 'closed'

/** One CJK character is as wide as the font size, so a width is a number of characters. */
export const READING_CHARACTERS: Record<ReadingWidth, number> = {
  narrow: 48,
  medium: 64,
  wide: Infinity
}
const TEXT_SIZE_PX: Record<TextSize, number> = { small: 14, medium: 15, large: 17 }

const MIN_TEXT = 536
/** As wide as the button that opens and closes a panel. */
const EDGE = 36
export const NOTES_PANEL_WIDTH = 280
const NAV_GAP = 24
/** The column between the text and the notes, where the bubbles are. */
const NOTES_GAP = 32
const COLLAPSED_START = 56
const COLLAPSED_END = 64

export const characterSize = (textSize: TextSize): number => TEXT_SIZE_PX[textSize]

export function readerFontSize(textSize: TextSize, zoomLevel: number): number {
  return Math.max(8, TEXT_SIZE_PX[textSize] + zoomLevel)
}

export type ReadingLayout = {
  /** Where the text starts, and how wide it is. */
  left: number
  size: number
  navDocked: boolean
  notesDocked: boolean
  /** Whether opening that side puts it beside the text rather than over it. */
  navFits: boolean
  notesFit: boolean
}

export function readingLayout({
  pane,
  width,
  fontSize,
  navWidth,
  hasNav,
  hasNotes,
  hasOpenNotes,
  nav,
  notes
}: {
  pane: number
  width: ReadingWidth
  fontSize: number
  navWidth: number
  hasNav: boolean
  hasNotes: boolean
  hasOpenNotes: boolean
  nav: PanelChoice
  notes: PanelChoice
}): ReadingLayout {
  const startOf = (docked: boolean): number =>
    docked ? EDGE + navWidth + NAV_GAP : hasNav ? COLLAPSED_START : NAV_GAP
  const endOf = (docked: boolean): number =>
    docked ? NOTES_GAP + NOTES_PANEL_WIDTH + EDGE : hasNotes ? COLLAPSED_END : NAV_GAP
  const roomFor = (navDocked: boolean, notesDocked: boolean): number =>
    pane - startOf(navDocked) - endOf(notesDocked)

  const navFits = hasNav && roomFor(true, false) >= MIN_TEXT
  const navDocked = navFits && nav !== 'closed'
  const notesFit = hasNotes && roomFor(navDocked, true) >= MIN_TEXT
  const notesDocked = notesFit && (notes === 'open' || (notes === 'auto' && hasOpenNotes))

  const room = Math.max(0, roomFor(navDocked, notesDocked))
  const size = Math.min(READING_CHARACTERS[width] * fontSize, room)
  const start = startOf(navDocked)
  // In the middle of the pane, unless a panel is in the way.
  const left = Math.max(start, Math.min(Math.floor((pane - size) / 2), start + room - size))
  return { left, size, navDocked, notesDocked, navFits, notesFit }
}
