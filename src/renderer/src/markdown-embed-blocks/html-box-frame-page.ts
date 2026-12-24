/** Puts a page into its frame; the function returned stops doing so. */
export function writeHtmlBoxFrame(frame: HTMLIFrameElement, html: string): () => void {
  frame.srcdoc = html
  return () => undefined
}
