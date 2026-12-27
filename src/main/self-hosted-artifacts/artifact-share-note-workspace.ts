import type { DiffComment } from '../../shared/file-review/diff-comment-types'
import type { NoteThreadChange } from '../../shared/markdown-reader/note-thread'
import { folderIdOfSelector } from '../../shared/workspace/identity/workspace-scope'
import {
  OWNER_RPC_CALLER_SCOPE,
  type RpcCallerScope
} from '../runtime/rpc/callers/rpc-caller-scope'

export type NotesUpdate = {
  diffComments?: DiffComment[]
  diffCommentsBase?: DiffComment[]
  noteThreadChanges?: NoteThreadChange[]
}

export type ImportWorktree = {
  id: string
  path: string
  hostId?: string
  diffComments?: DiffComment[]
}

/** The slice of the workspace runtime that owns review notes on this computer. */
export type ArtifactShareCommentImportRuntime = {
  peekPublishedWorkspaceFileTarget(request: {
    absolutePath: string
    executionHostId: 'local'
  }): { worktree: ImportWorktree; executionHostId: string } | null | undefined
  listManagedWorktrees(repo: undefined, limit: number): Promise<unknown>
  updateFolderWorkspace(
    id: string,
    updates: NotesUpdate,
    options: { requireUniqueId: true }
  ): Promise<{ diffComments?: DiffComment[] } | null>
  showManagedWorktree(selector: string, requiredHostId?: 'local'): Promise<ImportWorktree>
  updateManagedWorktreeMeta(
    selector: string,
    updates: NotesUpdate,
    writer: RpcCallerScope | undefined
  ): Promise<{ diffComments?: DiffComment[] } | void>
}

/** A published snapshot can predate a newly added workspace. Let the catalog refresh it first. */
export const refreshCatalog = (runtime: ArtifactShareCommentImportRuntime): Promise<unknown> =>
  runtime.listManagedWorktrees(undefined, 1)

export async function localWorkspace(
  runtime: ArtifactShareCommentImportRuntime,
  absolutePath: string,
  refreshed: Promise<unknown> = refreshCatalog(runtime)
): Promise<ImportWorktree | null> {
  const request = { absolutePath, executionHostId: 'local' } as const
  await refreshed
  const target = runtime.peekPublishedWorkspaceFileTarget(request)
  if (target?.executionHostId !== 'local') {
    return null
  }
  const { worktree } = target
  return folderIdOfSelector(worktree.id)
    ? worktree
    : runtime.showManagedWorktree(`id:${worktree.id}`, 'local')
}

export async function saveNotes(
  runtime: ArtifactShareCommentImportRuntime,
  worktree: ImportWorktree,
  mutation: NotesUpdate
): Promise<DiffComment[]> {
  const folderId = folderIdOfSelector(worktree.id)
  const saved = folderId
    ? await runtime.updateFolderWorkspace(folderId, mutation, { requireUniqueId: true })
    : await runtime.updateManagedWorktreeMeta(`id:${worktree.id}`, mutation, OWNER_RPC_CALLER_SCOPE)
  if (folderId && !saved) {
    throw new Error('The folder workspace is no longer available')
  }
  if (saved) {
    return saved.diffComments ?? []
  }
  return (await runtime.showManagedWorktree(`id:${worktree.id}`, 'local')).diffComments ?? []
}
