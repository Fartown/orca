import { useEffect, useEffectEvent, type RefObject } from 'react'
import type { ShareCommentList } from './use-share-comment-list'
import type { ShareFind } from './use-share-find'
import type { SharePanels } from './use-share-panels'
import { commentsAt } from '../ShareCommentHighlights'

const isIn = (target: EventTarget | null, selector: string): boolean =>
  target instanceof Element && target.closest(selector) !== null

/** The keys of the page, and the press beside a panel that closes it. */
export function useShareKeys({
  panels,
  find,
  findInput,
  openFind,
  onJump,
  onPrint,
  list,
  overlay,
  isPhone,
  onEscape
}: {
  panels: SharePanels
  find: ShareFind
  findInput: RefObject<HTMLInputElement | null>
  openFind: () => void
  onJump: () => void
  onPrint: () => void
  list: ShareCommentList
  /** The panel that is over the text. */
  overlay: RefObject<HTMLElement | null>
  isPhone: boolean
  onEscape: (() => void) | undefined
}): void {
  const onKey = useEffectEvent((event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || document.querySelector('[role="dialog"]')) {
      return
    }
    const key = event.key.toLowerCase()
    if (key === 'escape') {
      if (document.querySelector(':popover-open')) {
        return
      }
      if (panels.overlay) {
        panels.closeOverlay()
      } else if (onEscape) {
        onEscape()
      } else if (find.isOpen) {
        find.close()
      }
      return
    }
    if (event.metaKey || event.ctrlKey) {
      // Pressed again in the box, it is the browser's own search.
      const isAgain = key === 'f' && document.activeElement === findInput.current
      const isWriting = isIn(event.target, 'input, textarea, [contenteditable="true"]')
      const run =
        key === 'f' && !isAgain && !event.shiftKey
          ? openFind
          : key === 'g' && find.isOpen
            ? () => find.step(event.shiftKey ? -1 : 1)
            : key === 'k' && !event.shiftKey
              ? onJump
              : key === 'p' && !event.shiftKey
                ? onPrint
                : key === '\\' && !isPhone && !isWriting
                  ? panels.toggleBoth
                  : undefined
      if (run && !event.altKey) {
        event.preventDefault()
        run()
      }
      return
    }
    if (
      panels.isCommentsShown &&
      (key === 'j' || key === 'k') &&
      !event.altKey &&
      !isIn(event.target, 'input, textarea, [contenteditable="true"]')
    ) {
      list.step(key === 'j' ? 1 : -1)
    }
  })
  const onPress = useEffectEvent((event: PointerEvent): void => {
    const { target } = event
    // On a phone the scrim closes the contents, and the text above the comments can be read on.
    if (
      panels.overlay &&
      !isPhone &&
      !(target instanceof Node && overlay.current?.contains(target)) &&
      !isIn(target, '[data-share-panel-toggle], [data-share-bubble], [popover], [role="dialog"]') &&
      // The text of another comment shows that one in the panel, which stays.
      commentsAt(list.placements, event).length === 0
    ) {
      panels.closeOverlay()
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onPress)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onPress)
    }
  }, [])
}
