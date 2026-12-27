/** The page of a share scrolls as a whole: its box moves with the text, and its events come to the document. */
const isPage = (scroller: Element): boolean => scroller === scroller.ownerDocument.documentElement

/** Where the upper edge of what is seen is in the window. */
export const scrollerTop = (scroller: Element): number =>
  isPage(scroller) ? 0 : scroller.getBoundingClientRect().top

/** What the scroll events of `scroller` are sent to. */
export const scrollSource = (scroller: Element): EventTarget =>
  isPage(scroller) ? scroller.ownerDocument : scroller
