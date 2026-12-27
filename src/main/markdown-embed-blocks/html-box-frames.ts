import { protocol } from 'electron'
import {
  HTML_BOX_FRAME_PAGE,
  HTML_BOX_FRAME_SCHEME
} from '../../shared/markdown-embed-blocks/html-box-frame'

/** `standard` makes each address a site of its own; `secure` keeps what only secure pages may use. */
export const HTML_BOX_CUSTOM_SCHEME: Electron.CustomScheme = {
  scheme: HTML_BOX_FRAME_SCHEME,
  privileges: { standard: true, secure: true }
}

export function installHtmlBoxFrames(): void {
  protocol.handle(HTML_BOX_FRAME_SCHEME, ({ url }) =>
    new URL(url).pathname === '/'
      ? new Response(HTML_BOX_FRAME_PAGE, {
          headers: { 'content-type': 'text/html; charset=utf-8' }
        })
      : new Response(null, { status: 404 })
  )
}
