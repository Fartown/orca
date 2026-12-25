import { createContext } from 'react'
import { throwIfSignalAborted } from '../../../src/shared/concurrency/abort-signal-reason'
import { isRuntimePathAbsolute } from '../../../src/shared/file-access/cross-platform-path'
import { resolveMobileMarkdownHostFileLink } from '../files/markdown/mobile-markdown-host-file-link'
import { workspacePathBeside } from '../files/markdown/mobile-markdown-image-source'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import {
  loadMobileFilePreview,
  type MobileFilePreviewSource
} from '../files/preview/mobile-file-preview-request'
import { readMobileHtmlFileViaChunks } from '../files/preview/mobile-html-chunk-read'

/** The document that blocks stand in, on the host that has the files beside it. */
export type MobileEmbedDocument = {
  client: MobileFilePreviewRpcSender | null
  connected: boolean
  worktreeId: string
  /** Null while its host has yet to say where it is. */
  path: string | null
}

export const MobileEmbedDocumentContext = createContext<MobileEmbedDocument | null>(null)

/** Another number each time the reader has asked for the document again. */
export const MobileEmbedRefreshContext = createContext(0)

/** Whether there can be a file where a document says; one that climbs out of the workspace is not read. */
export const canBeBeside = (document: MobileEmbedDocument, path: string): boolean =>
  document.path === null ||
  workspacePathBeside(document.path, path) !== null ||
  isRuntimePathAbsolute(document.path) ||
  isRuntimePathAbsolute(path)

/** A file, by what the document beside it calls it. */
export type MobileEmbedFile = { worktreeId: string; documentPath: string; path: string }

/** Outside the workspace it is the computer that finds a file, as when its link is opened. */
async function findBeside(
  client: MobileFilePreviewRpcSender,
  { worktreeId, documentPath, path }: MobileEmbedFile
): Promise<MobileFilePreviewSource> {
  const inWorkspace = workspacePathBeside(documentPath, path)
  if (inWorkspace) {
    return { source: 'worktree', worktreeId, relativePath: inWorkspace }
  }
  const found = await resolveMobileMarkdownHostFileLink(
    client,
    { hostId: '', worktreeId, source: 'terminalArtifact', absolutePath: documentPath },
    path
  )
  if (!found.ok) {
    throw new Error(found.message)
  }
  const { source, worktreeId: ownerId, absolutePath, grantId, relativePath } = found.href.params
  return source === 'terminalArtifact' && absolutePath && grantId
    ? { source, worktreeId: ownerId, absolutePath, grantId }
    : { source: 'worktree', worktreeId: ownerId, relativePath: relativePath ?? '' }
}

/**
 * The whole text of a file beside a document; empty when nothing is in it. One that was read before
 * is only sent again when it has changed, or when the computer is too old to say so. Nothing more
 * is asked for once `signal` says that nobody waits for it.
 */
export async function readMobileEmbedFile(
  client: MobileFilePreviewRpcSender,
  named: MobileEmbedFile,
  wasRead: boolean,
  signal: AbortSignal
): Promise<string> {
  const source = await findBeside(client, named)
  throwIfSignalAborted(signal)
  const file =
    source.source === 'terminalArtifact' ? { source: source.source, artifact: source } : source
  if (wasRead) {
    const now = await readMobileHtmlFileViaChunks(client, file, { signal })
    if (now.status === 'ready') {
      return now.content
    }
    throwIfSignalAborted(signal)
  }
  const isCurrent = (): boolean => !signal.aborted
  const read = await loadMobileFilePreview(client, source, undefined, { isCurrent, signal })
  throwIfSignalAborted(signal)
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
  const whole = await readMobileHtmlFileViaChunks(client, file, { signal })
  if (whole.status === 'unavailable') {
    throw new Error('file_too_large')
  }
  return whole.content
}
