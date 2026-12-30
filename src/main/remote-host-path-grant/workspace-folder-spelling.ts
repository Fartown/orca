import { realpath } from 'node:fs/promises'
import { dirname } from 'node:path'
import { mapWithConcurrency } from '#shared/concurrency/map-with-concurrency'
import { withTimeout } from '#shared/concurrency/promise-timeout-fallback'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import {
  normalizeRuntimePathForComparison,
  rebasePathInsideRoot
} from '#shared/file-access/cross-platform-path'
import type { FolderWorkspace } from '#shared/folder-workspaces/folder-workspace-types'
import type { Worktree } from '#shared/worktree/types'
import { guardWslUncPathAccess } from '../wsl/filesystem/wsl-unc-access-gate'

// A click waits on these reads, so a hung mount may delay it only briefly.
const FOLDER_READ_BUDGET_MS = 1000
const FOLDER_READ_CONCURRENCY = 2

/** The folders this machine's workspaces are registered under. */
export async function listLocalWorkspaceFolders(
  worktrees: Promise<readonly Pick<Worktree, 'path' | 'hostId'>[]>,
  folderWorkspaces: readonly Pick<FolderWorkspace, 'folderPath' | 'connectionId'>[]
): Promise<string[]> {
  return [
    ...(await worktrees)
      .filter(({ hostId }) => !hostId || hostId === LOCAL_EXECUTION_HOST_ID)
      .map(({ path }) => path),
    ...folderWorkspaces
      .filter(({ connectionId }) => !connectionId)
      .map(({ folderPath }) => folderPath)
  ]
}

/**
 * The path a workspace knows this file by, when the given one reaches the workspace's folder another
 * way, such as through a symlinked home; null when no workspace holds it. Only the folder is matched,
 * so a symlink inside the workspace still opens under its own name.
 */
export function spellPathAsItsWorkspaceDoes(
  absolutePath: string,
  currentFolder: string,
  listOtherFolders: () => Promise<readonly string[]>
): Promise<string | null> {
  if (isUncPath(absolutePath)) {
    return Promise.resolve(null)
  }
  const spell = async (): Promise<string | null> => {
    const ancestors = ancestorsOf(absolutePath)
    const realAncestors = await readRealPaths(ancestors)
    const spellUnder = async (folders: readonly string[]): Promise<string | null> => {
      const local = folders.filter((folder) => !isUncPath(folder))
      const realFolders = await readRealPaths(local)
      for (const [index, real] of realAncestors.entries()) {
        const folder = real === null ? -1 : realFolders.indexOf(real)
        if (folder !== -1) {
          return rebasePathInsideRoot(absolutePath, ancestors[index], local[folder])
        }
      }
      return null
    }
    const spelled =
      (await spellUnder([currentFolder])) ?? (await spellUnder(await listOtherFolders()))
    return spelled === absolutePath ? null : spelled
  }
  return withTimeout(spell(), FOLDER_READ_BUDGET_MS, null)
}

/** Nearest first, so a workspace nested in another is found before it. */
function ancestorsOf(absolutePath: string): string[] {
  const ancestors = [absolutePath]
  for (let path = dirname(absolutePath); path !== ancestors.at(-1); path = dirname(path)) {
    ancestors.push(path)
  }
  return ancestors
}

function readRealPaths(paths: readonly string[]): Promise<(string | null)[]> {
  return mapWithConcurrency(paths, FOLDER_READ_CONCURRENCY, (path) =>
    guardWslUncPathAccess(path, () => realpath(path)).then(
      normalizeRuntimePathForComparison,
      () => null
    )
  )
}

/** A network or WSL share: looking it up could contact another machine or start a distro. */
function isUncPath(path: string): boolean {
  return /^[\\/]{2}/.test(path)
}
