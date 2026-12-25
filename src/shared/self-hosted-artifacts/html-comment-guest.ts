import type { IpcRenderer } from 'electron'
import {
  attachHtmlCommentDocument,
  HTML_COMMENT_CHANNEL,
  type HtmlReviewCommand
} from './html-comment-document'

/** Keep the bridge in the isolated preload. Only the parent can initiate an attachment. */
export function installHtmlCommentGuest(ipc: Pick<IpcRenderer, 'sendToHost' | 'on'>): void {
  const entry = location.pathname
  if (!['file:', 'orca-preview:'].includes(location.protocol) || !/\.html?$/i.test(entry)) {
    return
  }
  let receive: ReturnType<typeof attachHtmlCommentDocument> | undefined
  ipc.on(HTML_COMMENT_CHANNEL, (_event, path: string, command: HtmlReviewCommand) => {
    if (entry !== path || location.pathname !== entry || !document.body) {
      return
    }
    if (!receive && command.type === 'marks') {
      receive = attachHtmlCommentDocument(document, (event) => {
        if (location.pathname === entry) {
          ipc.sendToHost(HTML_COMMENT_CHANNEL, entry, event)
        }
      })
    }
    receive?.(command)
    if (command.type === 'detach') {
      receive = undefined
    }
  })
}
