/** The desktop app gives each page an address of its own here, and with it a process of its own. */
export const HTML_BOX_FRAME_SCHEME = 'orca-html-box'

/** What the page a frame starts from says to be given its page. */
export const HTML_BOX_FRAME_ASKS = 'orca-html-box-frame'

/** The empty page a frame starts from. It asks for its page and becomes it. */
export const HTML_BOX_FRAME_PAGE = `<!doctype html>
<meta charset="utf-8" />
<script>
  // Only ever in a frame without an origin: opened as itself, it would run what it is sent as this site.
  if (window.origin === 'null' && parent !== window) {
    addEventListener('message', (event) => {
      if (event.source === parent && event.data && typeof event.data.orcaHtmlBoxPage === 'string') {
        document.open()
        document.write(event.data.orcaHtmlBoxPage)
        document.close()
      }
    })
    parent.postMessage('${HTML_BOX_FRAME_ASKS}', '*')
  }
</script>
`
