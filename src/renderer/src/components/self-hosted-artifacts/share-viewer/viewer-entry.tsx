import { createRoot } from 'react-dom/client'
import { installSharePrint } from './reader/share-print'
import { installShareTheme } from './reader/share-theme'
import { ShareViewerPage } from './ShareViewerPage'
import { installShareViewerClipboard } from './share-viewer-clipboard'
import { SHARE_ROOT_ELEMENT_ID, readShareDocument } from './viewer-document'
import { getShareViewerLanguage } from './viewer-i18n-shim'
import './viewer.css'

const shared = readShareDocument(window.document)
const root = window.document.getElementById(SHARE_ROOT_ELEMENT_ID)
if (shared && root) {
  installShareViewerClipboard()
  // Why: screen readers and CJK font fallback follow the language the page's copy is shown in.
  window.document.documentElement.lang = getShareViewerLanguage()
  // Before the first render, which draws the diagrams.
  installShareTheme()
  installSharePrint()
  if (!shared.html) {
    window.document.documentElement.classList.add('is-share-page')
    // The page goes back to the section that was read, which the browser does not know.
    window.history.scrollRestoration = 'manual'
  }
  createRoot(root).render(<ShareViewerPage document={shared} />)
}
