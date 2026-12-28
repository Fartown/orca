import { useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import {
  updateReaderPreferences,
  useReaderPreferences
} from '@/components/markdown-reader/layout/reader-preferences'
import {
  characterSize,
  readingWidthRange,
  type PanelChoice,
  type ReadingWidth,
  type ReadingWidthRange,
  type TextSize
} from '@/components/markdown-reader/layout/reading-layout'
import { setReadingWidth } from '@/components/markdown-reader/layout/reading-width-names'
import { holdReadingPlace } from '@/components/markdown-reader/layout/hold-reading-place'
import { useCloseWithBack } from './share-history'
import { shareReadingLayout, type ShareReadingLayout } from './share-reading-layout'
import { slideText } from './slide-text'

type Overlay = 'nav' | 'comments' | null

export type ShareWidth = {
  chosen: ReadingWidth
  range: ReadingWidthRange
  choose: (width: ReadingWidth) => void
  /** While the slider is dragged: at once, without a slide. */
  drag: (width: number) => void
}

export type SharePanels = {
  layout: ShareReadingLayout
  /** Undefined when all widths are the same here. */
  width: ShareWidth | undefined
  textSize: TextSize
  isNavShown: boolean
  isCommentsShown: boolean
  /** The one that is open over the text. */
  overlay: Overlay
  isNavDocked: boolean
  isCommentsDocked: boolean
  toggleNav: () => void
  toggleComments: () => void
  openComments: () => void
  closeOverlay: () => void
  toggleBoth: () => void
  setTextSize: (size: TextSize) => void
}

/** Which sides are open: beside the text where they fit, else over it. */
export function useSharePanels({
  viewport,
  isPhone,
  hasNav,
  scroller,
  body
}: {
  viewport: number
  isPhone: boolean
  hasNav: boolean
  scroller: RefObject<HTMLElement | null>
  body: RefObject<HTMLElement | null>
}): SharePanels {
  const { width, textSize, nav, notes } = useReaderPreferences()
  const [overlay, setOverlay] = useState<Overlay>(null)
  /** What the button for both sides puts back. */
  const [shownBefore, setShownBefore] = useState({ nav: true, comments: true })
  const layout = shareReadingLayout({ viewport, width, textSize, hasNav, nav, comments: notes })
  const isNavDocked = !isPhone && layout.navDocked
  const isCommentsDocked = !isPhone && layout.commentsDocked
  const isNavOver = hasNav && overlay === 'nav' && !isNavDocked
  const isCommentsOver = overlay === 'comments' && !isCommentsDocked
  const slide = (change: () => void): void => slideText(scroller.current, body.current, change)

  const closeOverlay = (): void => {
    if (overlay) {
      setOverlay(null)
    }
  }
  useCloseWithBack(overlay !== null, closeOverlay)
  /** The other side goes when both together leave too little for the text. */
  const other = (isDocked: boolean): PanelChoice | undefined =>
    isDocked ? (layout.bothFit ? 'open' : 'auto') : undefined
  const toggleNav = (): void => {
    if (isNavDocked) {
      slide(() => updateReaderPreferences({ nav: 'closed' }))
    } else if (isNavOver) {
      closeOverlay()
    } else if (isPhone || !layout.navFits) {
      setOverlay('nav')
    } else {
      const notesNext = other(isCommentsDocked)
      slide(() =>
        updateReaderPreferences({ nav: 'open', ...(notesNext ? { notes: notesNext } : {}) })
      )
    }
  }
  const openComments = (): void => {
    if (isCommentsDocked || isCommentsOver) {
      return
    }
    if (isPhone || !layout.commentsFit) {
      setOverlay('comments')
      return
    }
    const navNext = other(isNavDocked)
    slide(() => {
      setOverlay(null)
      updateReaderPreferences({ notes: 'open', ...(navNext ? { nav: navNext } : {}) })
    })
  }
  const toggleComments = (): void => {
    if (isCommentsDocked) {
      slide(() => updateReaderPreferences({ notes: 'closed' }))
    } else if (isCommentsOver) {
      closeOverlay()
    } else {
      openComments()
    }
  }
  const toggleBoth = (): void => {
    const isAnyDocked = isNavDocked || isCommentsDocked
    if (!isAnyDocked && (isNavOver || isCommentsOver)) {
      closeOverlay()
      return
    }
    // Without room for either side one opens over the text, as from the edge of the window.
    if (!(hasNav && layout.navFits) && !layout.commentsFit) {
      setOverlay(hasNav ? 'nav' : 'comments')
      return
    }
    slide(() => {
      setOverlay(null)
      if (isAnyDocked) {
        setShownBefore({ nav: isNavDocked, comments: isCommentsDocked })
        updateReaderPreferences({ nav: 'closed', notes: 'closed' })
        return
      }
      const withNav = hasNav && layout.navFits && (shownBefore.nav || !layout.commentsFit)
      updateReaderPreferences({
        nav: withNav ? 'open' : 'closed',
        notes: !withNav || (shownBefore.comments && layout.bothFit) ? 'open' : 'closed'
      })
    })
  }
  const range = readingWidthRange(width, {
    pane: viewport,
    fontSize: characterSize(textSize),
    size: layout.size
  })
  return {
    layout,
    width: range
      ? {
          chosen: width,
          range,
          choose: (next) => slide(() => setReadingWidth(next)),
          drag: (next) => {
            const view =
              scroller.current && body.current
                ? { scroller: scroller.current, body: body.current, isLong: false }
                : null
            holdReadingPlace(view, () => flushSync(() => setReadingWidth(next)))
          }
        }
      : undefined,
    textSize,
    overlay: isNavOver ? 'nav' : isCommentsOver ? 'comments' : null,
    isNavDocked,
    isCommentsDocked,
    isNavShown: isNavDocked || isNavOver,
    isCommentsShown: isCommentsDocked || isCommentsOver,
    toggleNav,
    toggleComments,
    openComments,
    closeOverlay,
    toggleBoth,
    setTextSize: (next) => slide(() => updateReaderPreferences({ textSize: next }))
  }
}
