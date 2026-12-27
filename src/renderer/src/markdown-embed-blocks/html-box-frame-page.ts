import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { createNonSecureContextUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { HTML_BOX_FRAME_SCHEME } from '../../../shared/markdown-embed-blocks/html-box-frame'
import { startHtmlBoxFrame } from './html-box-frame-start'

/** Puts a page into its frame; the function returned stops doing so. */
export function writeHtmlBoxFrame(frame: HTMLIFrameElement, html: string): () => void {
  // Only the desktop app has addresses to give out.
  if (isWebClientLocation()) {
    frame.srcdoc = html
    return () => undefined
  }
  return startHtmlBoxFrame(
    frame,
    `${HTML_BOX_FRAME_SCHEME}://${createNonSecureContextUuid()}/`,
    html
  )
}
