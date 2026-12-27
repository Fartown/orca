import { useEffect, useMemo, useState } from 'react'
import type { MobileFilePreviewRpcSender } from '../files/preview/mobile-file-preview-operations'
import { mobileTaskFilePath } from '../files/session-documents/mobile-task-file-path'
import { isFloatingWorkspaceWorktreeId } from '../session/floating-workspace'
import { useOptionalRouteCapability } from '../worktree/execution-hosts/use-route-capability'
import type { MobileLostDocument } from './mobile-embed-document'

type Found = { written: string; path: string | null; error?: unknown }

/**
 * Where the document of a tab is, as its host names files; null until the host has said so. A tab
 * from before a restart may still name it from its checkout, and not from the task that is in.
 */
export function useDocumentPath(
  { relativePath, filePath }: { relativePath: string; filePath?: string },
  worktreeId: string,
  client: MobileFilePreviewRpcSender | null,
  refreshes: number
): { path: string | null; lost: MobileLostDocument | null } {
  const mayBeInTask =
    useOptionalRouteCapability('mobile.task-folders.v1') &&
    !isFloatingWorkspaceWorktreeId(worktreeId)
  const written = JSON.stringify([worktreeId, relativePath, filePath])
  const [found, setFound] = useState<Found>({ written: '', path: null })
  const [attempt, setAttempt] = useState(0)
  const { path, error } = !mayBeInTask
    ? { path: relativePath, error: undefined }
    : found.written === written
      ? found
      : { path: null, error: undefined }
  const isKnown = path !== null
  useEffect(() => {
    if (isKnown || !client) {
      return
    }
    let isLatest = true
    void mobileTaskFilePath(client, worktreeId, relativePath, filePath).then(
      (known) => isLatest && setFound({ written, path: known }),
      (reason: unknown) => isLatest && setFound({ written, path: null, error: reason })
    )
    return () => {
      isLatest = false
    }
  }, [attempt, client, filePath, isKnown, refreshes, relativePath, worktreeId, written])
  const lost = useMemo(
    () =>
      error === undefined
        ? null
        : {
            error,
            retry: () => {
              setFound({ written, path: null })
              setAttempt((value) => value + 1)
            }
          },
    [error, written]
  )
  return { path, lost }
}
