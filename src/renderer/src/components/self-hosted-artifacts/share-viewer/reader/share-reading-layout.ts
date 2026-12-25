import {
  characterSize,
  READING_CHARACTERS,
  READING_WIDTHS,
  type PanelChoice,
  type ReadingWidth,
  type TextSize
} from '@/components/markdown-reader/layout/reading-layout'

/** The panels and the title bar keep this far from the window; what opens a panel is in that margin. */
const EDGE = 40
const NAV_SIDE = EDGE + 240 + 32
/** One more column than on the left: the bubbles of the comments. */
const COMMENTS_SIDE = EDGE + 280 + 36
const CLOSED_START = 56
const CLOSED_END = 80
/** What is on the right of the title bar; the title is centered, so the left gives up as much. */
const TOOLS_SIDE = EDGE + 460 + 24
/** A width that is less than this much wider than the one before does not look like another. */
const STEP = 1.2

export type ShareReadingLayout = {
  left: number
  size: number
  navDocked: boolean
  commentsDocked: boolean
  /** Whether that side alone has room beside the text; else it opens over it. */
  navFits: boolean
  commentsFit: boolean
  bothFit: boolean
  /** Whether the widths differ in a window this small. */
  isAdjustable: boolean
  titleRoom: number
}

/** The page is the whole window, so it has other margins than a reader in a pane of Orca. */
export function shareReadingLayout({
  viewport,
  width,
  textSize,
  hasNav,
  nav,
  comments
}: {
  viewport: number
  width: ReadingWidth
  textSize: TextSize
  hasNav: boolean
  nav: PanelChoice
  comments: PanelChoice
}): ShareReadingLayout {
  const level = READING_WIDTHS.indexOf(width)
  const character = characterSize(textSize)
  const ideal = READING_CHARACTERS[width] * character
  const least = READING_CHARACTERS.narrow * character
  const widest = viewport - CLOSED_START - CLOSED_END
  const startOf = (docked: boolean): number => (docked ? NAV_SIDE : CLOSED_START)
  const endOf = (docked: boolean): number => viewport - (docked ? COMMENTS_SIDE : CLOSED_END)
  const roomFor = (navDocked: boolean, commentsDocked: boolean): number =>
    endOf(commentsDocked) - startOf(navDocked)

  const placed = (): Pick<
    ShareReadingLayout,
    'navDocked' | 'commentsDocked' | 'navFits' | 'commentsFit' | 'size'
  > => {
    if (level === 0) {
      // The narrow text stays in the middle, whatever is opened beside it.
      const size = Math.min(ideal, widest)
      const side = Math.floor((viewport - size) / 2)
      const navFits = side >= NAV_SIDE
      const commentsFit = side >= COMMENTS_SIDE
      return {
        size,
        navFits,
        commentsFit,
        navDocked: hasNav && navFits && nav !== 'closed',
        commentsDocked: commentsFit && comments !== 'closed'
      }
    }
    const enough = READING_CHARACTERS[READING_WIDTHS[level - 1]!] * character * STEP
    const navFits = roomFor(true, false) >= least
    const isNavChosen = hasNav && navFits && nav === 'open'
    const isCommentsChosen = comments === 'open' && roomFor(isNavChosen, true) >= least
    const navDocked =
      isNavChosen || (hasNav && nav === 'auto' && roomFor(true, isCommentsChosen) >= enough)
    // Not by itself once the other side is closed: a button moves only its own side.
    const commentsDocked =
      isCommentsChosen || (comments === 'auto' && roomFor(hasNav, true) >= enough)
    return {
      navFits,
      commentsFit: roomFor(false, true) >= least,
      navDocked,
      commentsDocked,
      size: Math.min(ideal, roomFor(navDocked, commentsDocked))
    }
  }

  const { size, navDocked, commentsDocked, navFits, commentsFit } = placed()
  const centered = Math.floor((viewport - size) / 2)
  return {
    left: Math.min(Math.max(centered, startOf(navDocked)), endOf(commentsDocked) - size),
    size,
    navDocked,
    commentsDocked,
    navFits,
    commentsFit,
    bothFit: level === 0 || roomFor(true, true) >= least,
    isAdjustable: widest > least,
    titleRoom: viewport - 2 * TOOLS_SIDE
  }
}
