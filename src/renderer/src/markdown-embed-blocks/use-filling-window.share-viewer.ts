import { useLayoutEffect } from 'react'
import { useCloseWithBack } from '@/components/self-hosted-artifacts/share-viewer/reader/share-history'
import type * as AppWindow from './use-filling-window'

const NO_BUTTONS = { start: false, end: false }

/** A browser keeps its own buttons outside the page. */
export const useWindowButtons: typeof AppWindow.useWindowButtons = () => NO_BUTTONS

/** A shared page has no tabs or panes behind a block that fills it, but a phone has a "back". */
export const useFillingWindow: typeof AppWindow.useFillingWindow = (
  _surface,
  filling,
  { close }
) => {
  useCloseWithBack(filling, close)
  // The text behind it does not scroll along.
  useLayoutEffect(() => {
    if (!filling) {
      return
    }
    const { style } = document.body
    style.overflow = 'hidden'
    return () => {
      style.overflow = ''
    }
  }, [filling])
}
