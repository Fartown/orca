import { HTML_BOX_FRAME_ASKS } from '../../../shared/markdown-embed-blocks/html-box-frame'

/** Starts a frame from the empty page at `address`, which asks for its page and becomes it. */
export function startHtmlBoxFrame(
  frame: HTMLIFrameElement,
  address: string,
  html: string
): () => void {
  const onMessage = (event: MessageEvent): void => {
    if (event.source === frame.contentWindow && event.data === HTML_BOX_FRAME_ASKS) {
      frame.contentWindow?.postMessage({ orcaHtmlBoxPage: html }, '*')
    }
  }
  window.addEventListener('message', onMessage)
  frame.src = address
  return () => window.removeEventListener('message', onMessage)
}
