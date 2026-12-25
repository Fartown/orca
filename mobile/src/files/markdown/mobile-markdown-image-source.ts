import {
  isWindowsAbsolutePathLike,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../src/shared/file-access/cross-platform-path'
import { translate } from '../../i18n/mobile-i18n'
import { routeMarkdownHref } from '../../components/markdown/links/markdown-href-routing'
import type { MobileFilePreviewRpcSender } from '../preview/mobile-file-preview-operations'
import { loadMobileFilePreview } from '../preview/mobile-file-preview-request'
import { classifyMobileArtifact } from '../preview/mobile-artifact-kind'
import { svgMarkupDataUri } from '../../../../src/shared/file-preview/svg-document'
import { readableSvgDataUri } from '../../../../src/shared/markdown-embed-blocks/readable-svg-image'
import { loadHostDocumentImage } from '../../markdown-host-images/host-document-image'
import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

// The shell refuses network requests, so the host fetches remote images and returns their bytes.
const remoteImageRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'linkPreview.image-or-skip',
    method: 'linkPreview.image',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'link-preview-image',
      z.object({ dataUri: z.string().startsWith('data:image/').nullable() })
    )
  })
)

// Absolute paths leave the workspace, as does every image beside an external file.
function isOutsideWorkspace(path: string): boolean {
  return /^[\\/]/.test(path) || isWindowsAbsolutePathLike(path) || path.includes('\0')
}

/** Where in the workspace a file named beside a document is; null when it is not in there. */
export function workspacePathBeside(documentPath: string, path: string): string | null {
  if (isOutsideWorkspace(path) || isOutsideWorkspace(documentPath)) {
    return null
  }
  const source = documentPath.replaceAll('\\', '/')
  const directory = source.slice(0, source.lastIndexOf('/') + 1)
  return relativePathInsideRoot('/workspace', resolveRuntimePath(`/workspace/${directory}`, path))
}

export async function loadMarkdownPreviewImage(
  ...request: Parameters<typeof readMarkdownPreviewImage>
): Promise<string> {
  return readableSvgDataUri(await readMarkdownPreviewImage(...request))
}

async function readMarkdownPreviewImage(
  client: MobileFilePreviewRpcSender | null,
  worktreeId: string,
  documentPath: string,
  href: string,
  signal?: AbortSignal
): Promise<string> {
  if (/^https?:\/\//i.test(href)) {
    if (!client) {
      throw new Error('Waiting for host…')
    }
    const result = remoteImageRead.interpret(await remoteImageRead.request(client, { url: href }))
    if (result.accepted && result.value.dataUri) {
      return result.value.dataUri
    }
    throw new Error(translate('files.markdownPreviewImage.loadFailed', 'Unable to load image'))
  }
  const link = routeMarkdownHref(href)
  if (link.kind !== 'file') {
    throw new Error('Unsupported image location')
  }
  const path = link.pathText
  if (isOutsideWorkspace(path) || isOutsideWorkspace(documentPath)) {
    return loadHostDocumentImage(client, worktreeId, documentPath, path, signal)
  }
  const relativePath = workspacePathBeside(documentPath, path)
  const artifactKind = relativePath ? classifyMobileArtifact(relativePath) : null
  if (!relativePath || (artifactKind !== 'image' && artifactKind !== 'vector')) {
    throw new Error('Unsupported image location')
  }
  if (!client) {
    throw new Error('Waiting for host…')
  }
  const result = await loadMobileFilePreview(client, worktreeId, relativePath)
  if (result.status === 'ready' && result.kind === 'image') {
    return result.dataUri
  }
  if (result.status === 'ready' && result.kind === 'svg' && !result.truncated) {
    return svgMarkupDataUri(result.content)
  }
  throw new Error(
    'message' in result
      ? result.message
      : translate('files.markdownPreviewImage.loadFailed', 'Unable to load image')
  )
}
