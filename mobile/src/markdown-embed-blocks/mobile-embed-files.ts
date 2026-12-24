import { createContext } from 'react'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import { loadMobileFilePreview } from '../files/preview/mobile-file-preview-request'
import { readMobileHtmlFileViaChunks } from '../files/preview/mobile-html-chunk-read'

/** The document that blocks stand in, on the host that has the files beside it. */
export type MobileEmbedDocument = {
  client: MobileFilePreviewRpcSender | null
  connected: boolean
  worktreeId: string
  path: string
}

export const MobileEmbedDocumentContext = createContext<MobileEmbedDocument | null>(null)

/** Another number each time the reader has asked for the document again. */
export const MobileEmbedRefreshContext = createContext(0)

/**
 * The whole text of a workspace file; empty when nothing is in it. One that was read before is only
 * sent again when it has changed, or when the computer is too old to say so.
 */
export async function readMobileEmbedFile(
  client: MobileFilePreviewRpcSender,
  worktreeId: string,
  relativePath: string,
  wasRead: boolean
): Promise<string> {
  if (wasRead) {
    const now = await readMobileHtmlFileViaChunks(client, { worktreeId, relativePath })
    if (now.status === 'ready') {
      return now.content
    }
  }
  const read = await loadMobileFilePreview(client, worktreeId, relativePath)
  if (read.status === 'empty') {
    return ''
  }
  if (read.status !== 'ready' || !('content' in read)) {
    throw new Error('message' in read ? read.message : '')
  }
  if (!read.truncated) {
    return read.content
  }
  // One read stops at half a megabyte, which a board with pictures in it soon is.
  const whole = await readMobileHtmlFileViaChunks(client, { worktreeId, relativePath })
  if (whole.status === 'unavailable') {
    throw new Error('file_too_large')
  }
  return whole.content
}
