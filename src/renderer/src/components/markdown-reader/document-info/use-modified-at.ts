import { useEffect, useState } from 'react'
import { getReachableRuntimeEnvironmentIds } from '@/app-shell/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { getEditorFileReadContext } from '@/lib/editor/file-operations/editor-file-operation-owner'
import { statRuntimePath } from '@/runtime/files/metadata/runtime-file-metadata-client'
import { useAppStore } from '@/store/index'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { selectMarkdownDocumentWorktreePath } from '../../editor/markdown/documents/markdown-document-worktree-path-selector'

const SETTLED_MS = 600

/** When a file on the host of `file` last changed; null while that host is out of contact. */
export async function readModifiedAt(file: OpenFile, filePath: string): Promise<number | null> {
  const state = useAppStore.getState()
  try {
    const context = getEditorFileReadContext(
      state,
      file,
      selectMarkdownDocumentWorktreePath(state, file.worktreeId)
    )
    const { target, connectionId } = context
    const isInContact =
      target.kind === 'environment'
        ? getReachableRuntimeEnvironmentIds(state).includes(target.environmentId)
        : !connectionId || state.sshConnectionStates.get(connectionId)?.status === 'connected'
    return isInContact ? (await statRuntimePath(context, filePath)).mtime : null
  } catch {
    return null
  }
}

export function useModifiedAt(file: OpenFile, content: string): number | null {
  const [modified, setModified] = useState<{ id: string; at: number } | null>(null)
  useEffect(() => {
    let isCurrent = true
    // Not on every key: an edit is saved a moment later.
    const timer = setTimeout(
      () =>
        void readModifiedAt(file, file.filePath).then((at) => {
          if (isCurrent && at !== null) {
            setModified({ id: file.id, at })
          }
        }),
      SETTLED_MS
    )
    return () => {
      isCurrent = false
      clearTimeout(timer)
    }
  }, [file, content])
  return modified?.id === file.id ? modified.at : null
}
