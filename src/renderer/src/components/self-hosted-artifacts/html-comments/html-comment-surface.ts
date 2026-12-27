import {
  attachHtmlCommentDocument,
  HTML_COMMENT_CHANNEL,
  type HtmlReviewCommand,
  type HtmlReviewEvent,
  type HtmlSelection
} from '../../../../../shared/self-hosted-artifacts/html-comment-document'

export type HtmlSurface = Electron.WebviewTag | HTMLIFrameElement

export function positionHtmlSelection(
  selection: HtmlSelection | null,
  webview: HtmlSurface,
  root: HTMLElement | null
): { target: HtmlSelection; left: number; top: number; wholeBlock: boolean } | null {
  if (!selection?.width || !selection.height || !root) {
    return null
  }
  const surface = webview.getBoundingClientRect()
  const box = root.getBoundingClientRect()
  return {
    target: selection,
    wholeBlock: selection.wholeBlock,
    left: Math.max(
      2,
      Math.min(
        surface.right - box.left - (selection.wholeBlock ? 26 : 106),
        surface.left - box.left + (selection.left * surface.width) / selection.width
      )
    ),
    top: Math.max(
      2,
      Math.min(
        surface.bottom - box.top - 36,
        surface.top - box.top + (selection.top * surface.height) / selection.height
      )
    )
  }
}

export function connectHtmlSurface(
  surface: HtmlSurface,
  emit: (event: HtmlReviewEvent) => void
): (command: HtmlReviewCommand) => void {
  if (surface instanceof HTMLIFrameElement) {
    const doc = surface.contentDocument
    if (!doc?.body || doc.location.pathname !== location.pathname) {
      return () => {}
    }
    return attachHtmlCommentDocument(doc, emit)
  }

  const guest = surface
  let path = ''
  let marks: HtmlReviewCommand = { type: 'marks', marks: [] }
  const send = (command: HtmlReviewCommand): void => {
    if (command.type === 'marks') {
      marks = command
    }
    if (command.type === 'detach') {
      surface.removeEventListener('ipc-message', onMessage)
      surface.removeEventListener('dom-ready', ready)
    }
    if (path && surface.isConnected) {
      try {
        void surface.send(HTML_COMMENT_CHANNEL, path, command).catch(() => {})
      } catch {
        // A guest that is being replaced throws at once; its successor gets the marks when ready.
      }
    }
  }
  function onMessage(event: Electron.IpcMessageEvent): void {
    if (event.channel === HTML_COMMENT_CHANNEL && event.args[0] === path) {
      emit(event.args[1])
    }
  }
  function ready(): void {
    try {
      path = new URL(guest.getURL()).pathname
      send(marks)
    } catch {
      // A newly attached guest has no URL until dom-ready.
    }
  }
  surface.addEventListener('ipc-message', onMessage)
  surface.addEventListener('dom-ready', ready)
  ready()
  return send
}

export type HtmlPlacement = Extract<HtmlReviewEvent, { type: 'missing' }>['placements'][number]

export function openHtmlReview(
  surface: HtmlSurface,
  emit: (event: Exclude<HtmlReviewEvent, { type: 'verified' }>) => void
) {
  let pending: { requestId: string; finish: (valid: boolean) => void } | null = null
  const send = connectHtmlSurface(surface, (event) => {
    if (event.type === 'verified') {
      if (pending?.requestId === event.requestId) {
        pending.finish(event.valid)
      }
    } else {
      emit(event)
    }
  })
  return {
    send,
    verify(anchor: HtmlSelection): Promise<boolean> {
      pending?.finish(false)
      return new Promise((resolve) => {
        const requestId = newOperationId()
        const timer = window.setTimeout(() => pending?.finish(false), 2500)
        pending = {
          requestId,
          finish(valid) {
            clearTimeout(timer)
            pending = null
            resolve(valid)
          }
        }
        send({ type: 'verify', requestId, anchor })
      })
    },
    dispose(): void {
      pending?.finish(false)
      send({ type: 'detach' })
    }
  }
}

export function newOperationId(): string {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('')
  return `${Date.now()}-${nonce}`
}
