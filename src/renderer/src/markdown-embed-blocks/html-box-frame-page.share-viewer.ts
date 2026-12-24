/** The address of the empty page beside this file, written in by the share page build. */
declare const __ORCA_SHARE_VIEWER_HTML_BOX_FRAME__: string

/**
 * A shared document allows no scripts but its own, and a frame given its page as `srcdoc` would
 * take that over. One with an address of its own does not, and writes out the page it is sent.
 */
export function writeHtmlBoxFrame(frame: HTMLIFrameElement, html: string): () => void {
  const onMessage = (event: MessageEvent): void => {
    if (event.source === frame.contentWindow && event.data === 'orca-html-box-frame') {
      frame.contentWindow?.postMessage({ orcaHtmlBoxPage: html }, '*')
    }
  }
  window.addEventListener('message', onMessage)
  frame.src = new URL(__ORCA_SHARE_VIEWER_HTML_BOX_FRAME__, import.meta.url).href
  return () => window.removeEventListener('message', onMessage)
}
