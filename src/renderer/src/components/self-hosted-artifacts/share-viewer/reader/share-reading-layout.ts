import {
  characterSize,
  idealReadingSize,
  READING_CHARACTERS,
  READING_WIDTHS,
  type PanelChoice,
  type ReadingWidth,
  type TextSize
} from '@/components/markdown-reader/layout/reading-layout'

import { largeTitleWidth } from './title-width'

/** The panels and the title bar keep this far from the window; what opens a panel is in that margin. */
const EDGE = 40
const NAV_SIDE = EDGE + 240 + 32
/** One more column than on the left: the bubbles of the comments. */
const COMMENTS_SIDE = EDGE + 280 + 36
const CLOSED_START = 56
const CLOSED_END = 80
/** The title in the bar keeps this far from what stands beside it. */
const TITLE_GAP = 24
/** The buttons on the right of the bar, all of them and the two that always stay. */
const TOOLS = 176
const WIDTHS = 54
const FOLDED_TOOLS = 64
/** With less than this beside the title, it makes way for the search. */
const LEAST_FIND_WIDTH = 320
/** With less than this beside the title, who shares the document is not told. */
const LEAST_ORIGIN_WIDTH = 110
/** What opens below the title, which is in the bar, is this far down: clear of the shade of the bar. */
export const BELOW_BAR = 12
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
}

export type ShareBarLayout = {
  /** For `share-reader.css`. The end of the title is cut off when it is wider than its room. */
  style: Record<`--${string}`, string>
  isTitleCut: boolean
  /** Most buttons are in the menu, to leave the title more room. */
  areToolsFolded: boolean
  hasOrigin: boolean
  /** Not shown while something is looked for, which takes its room. */
  isTitleYielding: boolean
}

/** The title is in the middle of the window, so the left gives up as much as the buttons take. */
export function shareBarLayout(
  { isAdjustable }: ShareReadingLayout,
  { viewport, title, isFinding }: { viewport: number; title: string; isFinding: boolean }
): ShareBarLayout {
  const titleSize = viewport < 1024 ? 26 : 34
  const titleWidth = largeTitleWidth(title, titleSize)
  const tools = isAdjustable ? TOOLS + WIDTHS : TOOLS
  const roomBeside = (taken: number): number => viewport - 2 * (EDGE + taken + TITLE_GAP)
  const areToolsFolded = titleWidth > roomBeside(tools)
  const titleRoom = roomBeside(areToolsFolded ? FOLDED_TOOLS : tools)
  const side = Math.floor((viewport - Math.min(titleWidth, titleRoom)) / 2) - EDGE - TITLE_GAP
  const isTitleYielding = isFinding && side < LEAST_FIND_WIDTH
  return {
    style: {
      '--share-title-size': `${titleSize}px`,
      '--share-title-room': `${titleRoom}px`,
      '--share-bar-side': isTitleYielding ? '100%' : `${side}px`
    },
    isTitleCut: titleWidth > titleRoom,
    areToolsFolded,
    hasOrigin: side >= LEAST_ORIGIN_WIDTH,
    isTitleYielding
  }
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
  const ideal = idealReadingSize(width, character, viewport)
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
    const enough = idealReadingSize(READING_WIDTHS[level - 1]!, character, viewport) * STEP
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
    isAdjustable: widest > least
  }
}
