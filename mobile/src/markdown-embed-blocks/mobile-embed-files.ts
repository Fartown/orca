import { createContext } from 'react'
import {
  isRuntimePathAbsolute,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../src/shared/file-access/cross-platform-path'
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

/** Where in the workspace a file named beside a document is; null when it is not in there. */
export function workspacePathBeside(documentPath: string, path: string): string | null {
  if (isRuntimePathAbsolute(documentPath) || isRuntimePathAbsolute(path) || path.includes('\0')) {
    return null
  }
  const source = documentPath.replaceAll('\\', '/')
  const folder = source.slice(0, source.lastIndexOf('/') + 1)
  return relativePathInsideRoot('/workspace', resolveRuntimePath(`/workspace/${folder}`, path))
}

/** The whole text of a workspace file; empty when nothing is in it. */
export async function readMobileEmbedFile(
  client: MobileFilePreviewRpcSender,
  worktreeId: string,
  relativePath: string
): Promise<string> {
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
