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
  return (
    /^file:/i.test(path) ||
    /^[\\/]/.test(path) ||
    isWindowsAbsolutePathLike(path) ||
    path.includes('\0')
  )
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
  // Ignore #L1 on images, but preserve internal file links that start with #.
  const local = href.trim()
  const suffix = local.search(/[?#]/)
  const sourcePath = suffix > 0 ? local.slice(0, suffix).trimEnd() : local
  // Escape stray percent signs so the router can still decode %23 and other escapes together.
  const encoded = sourcePath.startsWith('#')
    ? sourcePath
    : sourcePath.replace(/%(?![\da-f]{2})/gi, '%25')
  const link = routeMarkdownHref(encoded)
  if (link.kind !== 'file') {
    throw new Error('Unsupported image location')
  }
  // Invalid UTF-8 leaves the URL untouched. Avoid decoding a valid %2523 twice.
  const path = link.pathText === encoded ? sourcePath.replaceAll('%23', '#') : link.pathText
  // GitHub reads a path such as /assets/logo.png from the repository root, not the disk root.
  // A file: or sandbox: URL also routes to such a path, but names the disk root.
  const fromRoot = href.startsWith('/') && /^\/(?![\\/])/.test(path)
  const target = fromRoot ? `.${path}` : path
  if (isOutsideWorkspace(target) || isOutsideWorkspace(documentPath)) {
    return loadHostDocumentImage(client, worktreeId, documentPath, path, signal)
  }
  const relativePath = workspacePathBeside(fromRoot ? '' : documentPath, target)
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
  if (fromRoot && result.status === 'error') {
    // Without such a file it is one on the host's disk, as for a link and on desktop.
    return loadHostDocumentImage(client, worktreeId, documentPath, path, signal)
  }
  throw new Error(
    'message' in result
      ? result.message
      : translate('files.markdownPreviewImage.loadFailed', 'Unable to load image')
  )
}
