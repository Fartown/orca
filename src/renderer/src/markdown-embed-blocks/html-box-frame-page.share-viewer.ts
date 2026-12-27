import { startHtmlBoxFrame } from './html-box-frame-start'

/** The address of the empty page beside this file, written in by the share page build. */
declare const __ORCA_SHARE_VIEWER_HTML_BOX_FRAME__: string

/**
 * A shared document allows no scripts but its own, and a frame given its page as `srcdoc` would
 * take that over. One with an address of its own does not.
 */
export const writeHtmlBoxFrame = (frame: HTMLIFrameElement, html: string): (() => void) =>
  startHtmlBoxFrame(
    frame,
    new URL(__ORCA_SHARE_VIEWER_HTML_BOX_FRAME__, import.meta.url).href,
    html
  )
