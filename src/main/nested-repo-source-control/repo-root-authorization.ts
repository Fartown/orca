import fs from 'node:fs/promises'
import path from 'node:path'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { TaskFolderMemberCheckout } from '../../shared/project/task-folder/task-folder-types'
import { resolveRegisteredWorktreePath } from '../workspaces/authorized-roots/registered-worktree-roots-cache'
import { readWorktreeMetaForHost } from '../persistence/host-qualified-worktree-meta'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { isCanonicalPathContained } from '../runtime/workspaces/task-folder/task-folder-symlink'

/** This host's authorized roots, canonicalized once per authorization. */
export async function readCanonicalAllowedRoots(store: RuntimeStore): Promise<string[]> {
  const { getAllowedRoots } = await import('../filesystem/access/filesystem-allowed-roots')
  const allowedRoots = await getAllowedRoots(store)
  return (
    await Promise.all(allowedRoots.map((root) => fs.realpath(root).catch(() => null)))
  ).filter((root): root is string => root !== null)
}

/**
 * The canonical repository root inside this host's authorized roots, or a throw for anything else.
 * A worktree Orca has registered is trusted even outside those roots, as the file authorization
 * does; every step is asynchronous, because the main process must not stat synchronously.
 */
export async function authorizeRepoRoot(
  store: RuntimeStore,
  repoRootPath: string,
  allowedRoots?: readonly string[]
): Promise<string> {
  const roots = allowedRoots ?? (await readCanonicalAllowedRoots(store))
  const real = await fs.realpath(repoRootPath).catch(() => null)
  if (!real) {
    throw new Error('Access denied: repository root could not be resolved')
  }
  if (!roots.some((root) => isCanonicalPathContained(real, root))) {
    await resolveRegisteredWorktreePath(real, store)
  }
  const stat = await fs.stat(real).catch(() => null)
  if (!stat?.isDirectory()) {
    throw new Error('Repository root is not a directory')
  }
  return real
}

/**
 * The Git member checkout this host recorded for a workspace. The caller's root must be that
 * checkout, so a client cannot read a repository the workspace does not contain.
 */
export function findWorkspaceMemberCheckout(
  store: RuntimeStore,
  worktreeId: string,
  memberId: string,
  repoRootPath: string
): TaskFolderMemberCheckout | undefined {
  const members =
    readWorktreeMetaForHost(store, worktreeId, LOCAL_EXECUTION_HOST_ID)?.taskFolderMembers ?? []
  const targetPath = path.resolve(repoRootPath)
  return members.find(
    (entry) =>
      entry.kind === 'git' &&
      entry.memberId === memberId &&
      path.resolve(entry.checkoutPath) === targetPath
  )
}
