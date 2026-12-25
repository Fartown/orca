import { createContext } from 'react'
import { throwIfSignalAborted } from '../../../src/shared/concurrency/abort-signal-reason'
import { PromiseSettlementWaiters } from '../../../src/shared/concurrency/promise-settlement-waiters'
import {
  isRuntimePathAbsolute,
  resolveRuntimePath
} from '../../../src/shared/file-access/cross-platform-path'
import { resolveMobileMarkdownHostFileLink } from '../files/markdown/mobile-markdown-host-file-link'
import { workspacePathBeside } from '../files/markdown/mobile-markdown-image-source'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import {
  loadMobileFilePreview,
  type MobileFilePreviewSource
} from '../files/preview/mobile-file-preview-request'
import { readMobileHtmlFileViaChunks, type FileStat } from '../files/preview/mobile-html-chunk-read'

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

/** All that is in a file, and what the file was like then, which a single read does not tell. */
type Whole = { content: string; stat?: FileStat }
export type MobileEmbedFileText = Whole & { key: string }

/** Nothing more is asked for once `signal` says that nobody waits for it. */
async function readWhole(
  client: MobileFilePreviewRpcSender,
  named: MobileEmbedFile,
  held: Whole | null,
  signal: AbortSignal
): Promise<Whole> {
  throwIfSignalAborted(signal)
  const source = await findBeside(client, named)
  throwIfSignalAborted(signal)
  const file =
    source.source === 'terminalArtifact' ? { source: source.source, artifact: source } : source
  if (held) {
    const { content, stat } = held
    const now = await readMobileHtmlFileViaChunks(client, file, {
      signal,
      held: stat && { content, stat }
    })
    if (now.status === 'ready') {
      return now
    }
    throwIfSignalAborted(signal)
  }
  const isCurrent = (): boolean => !signal.aborted
  const read = await loadMobileFilePreview(client, source, undefined, { isCurrent, signal })
  throwIfSignalAborted(signal)
  if (read.status === 'empty') {
    return { content: '' }
  }
  if (read.status !== 'ready' || !('content' in read)) {
    throw new Error('message' in read ? read.message : '')
  }
  if (!read.truncated) {
    return read
  }
  // One read stops at half a megabyte, which a board with pictures in it soon is.
  const whole = await readMobileHtmlFileViaChunks(client, file, { signal })
  if (whole.status === 'unavailable') {
    throw new Error('file_too_large')
  }
  return whole
}

type Read = {
  waiters: PromiseSettlementWaiters<MobileEmbedFileText>
  ended: AbortController
  held: MobileEmbedFileText | null
  /** Nothing has been asked for yet, so what comes is what is in the file from now on. */
  isAhead: boolean
}
const coming = new WeakMap<MobileFilePreviewRpcSender, Map<string, Read>>()

function begin(
  client: MobileFilePreviewRpcSender,
  file: MobileEmbedFile,
  key: string,
  onEnd: (read: Read) => void
): Read {
  const ended = new AbortController()
  const asked = Promise.resolve().then(async () => {
    read.isAhead = false
    return { ...(await readWhole(client, file, read.held, ended.signal)), key }
  })
  const read: Read = {
    waiters: new PromiseSettlementWaiters(asked, () => onEnd(read)),
    ended,
    held: null,
    isAhead: true
  }
  return read
}

/**
 * The text of a file beside a document, read once for all that want it at the same time. Of one that
 * is `held` only its size and age are asked for as long as nothing in it changes. With `isAgain`
 * something may have changed just now, and what is on its way already may be older than that.
 */
export function readMobileEmbedFile(
  client: MobileFilePreviewRpcSender,
  file: MobileEmbedFile,
  {
    held,
    isAgain,
    signal
  }: { held: MobileEmbedFileText | null; isAgain: boolean; signal: AbortSignal }
): Promise<MobileEmbedFileText> {
  const reads = coming.get(client) ?? new Map<string, Read>()
  coming.set(client, reads)
  const { worktreeId, documentPath, path } = file
  const place = resolveRuntimePath(resolveRuntimePath(documentPath, '..'), path)
  const key = JSON.stringify([worktreeId, workspacePathBeside(documentPath, path) ?? place])
  const drop = (over: Read): void => {
    if (reads.get(key) === over) {
      reads.delete(key)
    }
  }
  const known = reads.get(key)
  const read = known && (known.isAhead || !isAgain) ? known : begin(client, file, key, drop)
  reads.set(key, read)
  if (held?.key === key && !read.held?.stat) {
    read.held = held
  }
  return read.waiters.wait({
    signal,
    onAbandon() {
      if (read.waiters.waiterCount === 0) {
        drop(read)
        read.ended.abort()
      }
    }
  })
}
