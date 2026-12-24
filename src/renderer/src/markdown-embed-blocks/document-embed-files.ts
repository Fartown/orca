import type { LocalImageRuntimeContext } from '@/components/editor/document-images/local-image-src-path'
import { getLocalImageCacheKey } from '@/components/editor/document-images/local-image-src-path'
import { readLocalImagePreview } from '@/components/editor/document-images/local-image-src-reader'
import { subscribeToLocalImageCacheInvalidation } from '@/components/editor/document-images/local-image-src-cache'
import { resolveImageAbsolutePath } from '@/components/editor/markdown/link-routing/markdown-preview-links'
import { resolveNativeChatFileLink } from '@/components/native-chat/links/actions/native-chat-file-link'
import type { NativeChatFileLinkContext } from '@/components/native-chat/links/actions/native-chat-file-link-context'
import { getReachableRuntimeEnvironmentIds } from '@/hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { documentResourceAccess } from '@/lib/files/access/local-file-access'
import { isMissingRuntimePathError } from '@/runtime/files/metadata/runtime-file-metadata-client'
import type { RendererRuntimeFilePreviewResult } from '@/runtime/files/reads/runtime-paged-file-read'
import { useAppStore } from '@/store/index'
import { subscribeAppStoreKeys } from '@/store/use-app-store-keys'
import type { LocalFileAccess } from '../../../shared/file-access/local-file-access'
import { decodeSvgBase64 } from '../../../shared/file-preview/svg-document'
import { createNativeChatFileHref } from '../../../shared/native-chat/file-access/native-chat-href-routing'
import { embedFileHref, type EmbedFiles } from './embed-files'

/** Where a document's files are: undefined on this computer, null while that is not known yet. */
type DocumentHost = LocalImageRuntimeContext | null | undefined

/** Only the shared connection layer says whether a host may be read; nothing here reaches for one. */
function isInContact({ target, connectionId }: LocalImageRuntimeContext): boolean {
  const state = useAppStore.getState()
  return target.kind === 'environment'
    ? getReachableRuntimeEnvironmentIds(state).includes(target.environmentId)
    : !connectionId || state.sshConnectionStates.get(connectionId)?.status === 'connected'
}

function onBackInContact(host: LocalImageRuntimeContext, listener: () => void): () => void {
  let inContact = isInContact(host)
  return subscribeAppStoreKeys(['runtimeStatusByEnvironmentId', 'sshConnectionStates'], () => {
    const before = inContact
    inContact = isInContact(host)
    if (inContact && !before) {
      listener()
    }
  })
}

/** Hosts send an SVG file as the image it is, and any other text as text. */
function textOf(file: RendererRuntimeFilePreviewResult): string {
  if (file.binaryBytes) {
    return new TextDecoder().decode(file.binaryBytes)
  }
  const text = file.isBinary ? file.content && decodeSvgBase64(file.content) : file.content
  if (text === null || (file.isBinary && !text)) {
    throw new Error('Not a text file')
  }
  return text
}

/** Reads files the way images are read, from the host they are on. */
function hostEmbedFiles(
  host: DocumentHost,
  access: LocalFileAccess,
  locate: (path: string) => string | null
): EmbedFiles {
  return {
    key(path) {
      const absolutePath = locate(path)
      return (
        absolutePath && getLocalImageCacheKey(absolutePath, undefined, host ?? undefined, access)
      )
    },
    async read(path) {
      const absolutePath = locate(path)
      if (host === null) {
        // Asked again once the host is known.
        return new Promise<never>(() => undefined)
      }
      if (!absolutePath) {
        throw new Error('Leads nowhere')
      }
      const isAway = (): boolean => host !== undefined && !isInContact(host)
      if (isAway()) {
        return null
      }
      try {
        return textOf(await readLocalImagePreview(absolutePath, undefined, host, access))
      } catch (error) {
        if (isAway() || !isMissingRuntimePathError(error)) {
          return null
        }
        throw error
      }
    },
    subscribe(listener) {
      const stopInvalidation = subscribeToLocalImageCacheInvalidation(listener)
      const stopContact = host ? onBackInContact(host, listener) : null
      return () => {
        stopInvalidation()
        stopContact?.()
      }
    }
  }
}

/** The files a document names: a path starts at the document's folder. */
export const documentEmbedFiles = (filePath: string, host: DocumentHost): EmbedFiles =>
  hostEmbedFiles(host, documentResourceAccess(filePath), (path) =>
    resolveImageAbsolutePath(embedFileHref(path), filePath)
  )

/** The files a chat names: a path starts where the agent works. */
export const chatEmbedFiles = (
  context: NativeChatFileLinkContext | null,
  host: DocumentHost
): EmbedFiles =>
  hostEmbedFiles(
    host,
    documentResourceAccess(`${context?.pathBase ?? context?.worktreePath ?? ''}/chat`),
    (path) =>
      resolveNativeChatFileLink(createNativeChatFileHref(path, 'literal'), context)?.absolutePath ??
      null
  )
