import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import {
  pinTerminalArtifactGrantTarget,
  type TerminalArtifactGrantTarget
} from '@/runtime/files/grants/runtime-terminal-artifact-grant'
import { readRuntimeTerminalArtifactContent } from '@/runtime/files/grants/runtime-terminal-artifact-read'
import {
  readRemoteFilePreview,
  type RendererRuntimeFilePreviewResult
} from '@/runtime/files/reads/runtime-paged-file-read'
import { isPathInsideOrEqual, resolveRuntimePath } from '#shared/file-access/cross-platform-path'
import { filePreviewForPath } from '#shared/file-preview/file-preview-kind'
import { isWslUncPath } from '#shared/file-access/wsl-paths'

/**
 * Reads a file a paired host's document names from outside the document's workspace. Documents load
 * these unasked, so they follow the rule local ones do: a file in one of the host's workspaces, or in
 * the document's own folder. The host decides which workspace, as only it knows them all.
 */
export async function readHostDocumentResource(
  args: TerminalArtifactGrantTarget & { documentPath: string }
): Promise<RendererRuntimeFilePreviewResult> {
  const { documentPath, ...target } = args
  const pinned = pinTerminalArtifactGrantTarget(target)
  const { absolutePath, expectedEnvironmentPairingRevision } = pinned
  // Asking alone would make a Windows host contact the share.
  if (/^[\\/]{2}/.test(absolutePath) && !isWslUncPath(absolutePath)) {
    throw outsideDocumentError(absolutePath)
  }
  const documentFolder = resolveRuntimePath(documentPath, '..')
  const besideDocument = isPathInsideOrEqual(documentFolder, absolutePath)
  const resolved = await callRuntimeRpc(
    pinned.target,
    'files.resolveTerminalPath',
    {
      worktree: toRuntimeWorktreeSelector(pinned.worktreeId),
      pathText: absolutePath,
      crossWorkspace: true,
      // Elsewhere only a workspace's file is read, so no grant is asked for.
      ...(besideDocument ? {} : { existenceOnly: true })
    },
    { timeoutMs: 15_000, expectedEnvironmentPairingRevision }
  )
  if (!resolved.exists) {
    throw new Error(`File not found on its host: ${absolutePath}`)
  }
  if (resolved.relativePath) {
    return readRemoteFilePreview(
      {
        target: pinned.target,
        worktree: toRuntimeWorktreeSelector(resolved.worktree),
        relativePath: resolved.relativePath,
        expectedEnvironmentPairingRevision
      },
      { pageOversized: true, preferBinaryBytes: true }
    )
  }
  const granted = resolved.openTarget
  // The grant names the real file, so a symlink cannot lead out of the document's folder.
  if (
    !besideDocument ||
    granted?.kind !== 'absolute-file' ||
    !isPathInsideOrEqual(documentFolder, granted.absolutePath)
  ) {
    throw outsideDocumentError(absolutePath)
  }
  return readRuntimeTerminalArtifactContent(
    { ...pinned, absolutePath: granted.absolutePath, grantId: granted.grantId },
    filePreviewForPath(granted.absolutePath)?.kind === 'image'
      ? 'chat-image'
      : { pageOversizedBinary: false }
  )
}

function outsideDocumentError(absolutePath: string): Error {
  return new Error(`File is outside its document's folder and every workspace: ${absolutePath}`)
}
