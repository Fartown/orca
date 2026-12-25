import { useEffect, useState } from 'react'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import { mobileTaskFilePath } from '../files/session-documents/mobile-task-file-path'
import { isFloatingWorkspaceWorktreeId } from '../session/floating-workspace'
import { useOptionalRouteCapability } from '../worktree/execution-hosts/use-route-capability'

/**
 * Where the document of a tab is, as its host names files; null until the host has said so. A tab
 * from before a restart may still name it from its checkout, and not from the task that is in.
 */
export function useDocumentPath(
  { relativePath, filePath }: { relativePath: string; filePath?: string },
  worktreeId: string,
  client: MobileFilePreviewRpcSender | null
): string | null {
  const mayBeInTask =
    useOptionalRouteCapability('mobile.task-folders.v1') &&
    !isFloatingWorkspaceWorktreeId(worktreeId)
  const written = JSON.stringify([worktreeId, relativePath, filePath])
  const [found, setFound] = useState({ written: '', path: '' })
  const isKnown = !mayBeInTask || found.written === written
  useEffect(() => {
    if (isKnown || !client) {
      return
    }
    let isLatest = true
    void mobileTaskFilePath(client, worktreeId, relativePath, filePath).then(
      (path) => isLatest && setFound({ written, path }),
      () => isLatest && setFound({ written, path: relativePath })
    )
    return () => {
      isLatest = false
    }
  }, [client, filePath, isKnown, relativePath, worktreeId, written])
  return !mayBeInTask ? relativePath : isKnown ? found.path : null
}
