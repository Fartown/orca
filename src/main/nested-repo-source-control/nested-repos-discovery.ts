import type { Dirent } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { NestedRepoDiscoveryIncompleteReason } from '../../shared/nested-repo-source-control/types'
import type { DiscoveredGitRepoRoot } from '../../shared/project/source-control/multi-repo-source-control-types'
import {
  DEFAULT_SKIP_DIRS,
  probeGitMarker
} from '../runtime/workspaces/source-control/nested-git-root-discovery'
import { isCanonicalPathContained } from '../runtime/workspaces/task-folder/task-folder-symlink'

/** How far below a directory the scan does not expand a `.git` marker is still looked for. */
const EVIDENCE_LEVELS = 2

export type NestedReposScanOptions = {
  /** Maximum directory depth below the workspace root to expand (default: 3). */
  maxDepth?: number
  /** Maximum repositories returned (default: 50). */
  maxRepos?: number
  /** Wall-clock budget for the scan; the scan stops once it is exceeded. */
  timeoutMs?: number
  /** Canonical authorized roots that `.git` `gitdir:` pointer files may target (e.g. linked worktrees). */
  authorizedRoots?: readonly string[]
  /** Clock for the time budget; injectable so the budget is testable without waiting. */
  now?: () => number
}

export type NestedReposScanResult = {
  roots: DiscoveredGitRepoRoot[]
  /**
   * The first limit the scan reached, or null when no repository is known to be missing: `depth` (a
   * repository was seen below the scan depth), `repos` (the repository cap was reached with a
   * repository still to be found) or `time` (a repository was still queued when the budget ran out).
   */
  incomplete: NestedRepoDiscoveryIncompleteReason | null
}

type QueuedDirectory = { dirPath: string; relPath: string; depth: number }

function isEligibleSubdirectory(entry: Dirent): boolean {
  return entry.isDirectory() && !entry.isSymbolicLink() && !DEFAULT_SKIP_DIRS.has(entry.name)
}

async function readDirectory(dirPath: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dirPath, { withFileTypes: true })
  } catch {
    return []
  }
}

/** Whether a repository sits within `levels` directory levels below a directory the scan does not expand. */
async function hasRepositoryWithin(
  dirPath: string,
  entries: readonly Dirent[],
  levels: number,
  canonicalRoot: string,
  authorizedRoots: readonly string[] | undefined,
  expired: () => boolean
): Promise<boolean> {
  for (const entry of entries) {
    if (!isEligibleSubdirectory(entry) || expired()) {
      continue
    }
    const childPath = path.join(dirPath, entry.name)
    // The same probe the scan itself uses: an empty `.git` directory or a pointer file that leaves
    // the workspace is not a repository.
    if (await probeGitMarker(childPath, canonicalRoot, authorizedRoots)) {
      return true
    }
    if (levels > 1) {
      const childEntries = await readDirectory(childPath)
      if (
        await hasRepositoryWithin(
          childPath,
          childEntries,
          levels - 1,
          canonicalRoot,
          authorizedRoots,
          expired
        )
      ) {
        return true
      }
    }
  }
  return false
}

/** Whether a repository is among the queued directories or within `EVIDENCE_LEVELS` levels below one. */
async function queuedHasRepository(
  queue: readonly QueuedDirectory[],
  canonicalRoot: string,
  authorizedRoots: readonly string[] | undefined
): Promise<boolean> {
  const never = (): boolean => false
  for (const queued of queue) {
    if (await probeGitMarker(queued.dirPath, canonicalRoot, authorizedRoots)) {
      return true
    }
    const entries = await readDirectory(queued.dirPath)
    if (
      await hasRepositoryWithin(
        queued.dirPath,
        entries,
        EVIDENCE_LEVELS,
        canonicalRoot,
        authorizedRoots,
        never
      )
    ) {
      return true
    }
  }
  return false
}

/**
 * Bounded breadth-first scan for the Git repositories under a workspace root: the root itself and
 * the repositories nested inside it. Directories are never followed through symlinks and never
 * leave the root. A plain deep source tree costs one directory listing per directory; the extra
 * probing that proves a repository was missed runs only at a limit, and only a repository that
 * was actually seen makes the result incomplete.
 */
export async function scanNestedGitRoots(
  workspaceRoot: string,
  options: NestedReposScanOptions = {}
): Promise<NestedReposScanResult> {
  const canonicalRoot = await fs.realpath(workspaceRoot).catch(() => null)
  if (!canonicalRoot) {
    return { roots: [], incomplete: null }
  }
  const rootStat = await fs.stat(canonicalRoot).catch(() => null)
  if (!rootStat?.isDirectory()) {
    return { roots: [], incomplete: null }
  }

  const maxDepth = Math.max(0, Math.min(options.maxDepth ?? 3, 6))
  const maxRepos = Math.max(1, Math.min(options.maxRepos ?? 50, 128))
  const now = options.now ?? Date.now
  const deadline = options.timeoutMs && options.timeoutMs > 0 ? now() + options.timeoutMs : null
  const expired = (): boolean => deadline !== null && now() >= deadline

  const roots: DiscoveredGitRepoRoot[] = []
  const queue: QueuedDirectory[] = [{ dirPath: workspaceRoot, relPath: '.', depth: 0 }]
  let incomplete: NestedRepoDiscoveryIncompleteReason | null = null

  while (queue.length > 0) {
    if (expired()) {
      if (await queuedHasRepository(queue, canonicalRoot, options.authorizedRoots)) {
        incomplete ??= 'time'
      }
      break
    }
    const current = queue.shift()!
    const currentReal = await fs.realpath(current.dirPath).catch(() => null)
    if (!currentReal || !isCanonicalPathContained(currentReal, canonicalRoot)) {
      continue
    }

    const marker = await probeGitMarker(current.dirPath, canonicalRoot, options.authorizedRoots)
    if (marker) {
      roots.push({
        rootPath: current.dirPath,
        relativePath: current.relPath,
        displayName: path.basename(current.dirPath),
        isWorktreeOrSubmodule: marker === 'file'
      })
      if (roots.length >= maxRepos) {
        const entries = await readDirectory(current.dirPath)
        const missed =
          queue.length > 0
            ? await queuedHasRepository(queue, canonicalRoot, options.authorizedRoots)
            : await hasRepositoryWithin(
                current.dirPath,
                entries,
                EVIDENCE_LEVELS,
                canonicalRoot,
                options.authorizedRoots,
                expired
              )
        if (missed) {
          incomplete ??= 'repos'
        }
        break
      }
    }

    const entries = await readDirectory(current.dirPath)
    if (current.depth >= maxDepth) {
      if (
        await hasRepositoryWithin(
          current.dirPath,
          entries,
          EVIDENCE_LEVELS,
          canonicalRoot,
          options.authorizedRoots,
          expired
        )
      ) {
        incomplete ??= 'depth'
      }
      continue
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (isEligibleSubdirectory(entry)) {
        queue.push({
          dirPath: path.join(current.dirPath, entry.name),
          relPath: current.relPath === '.' ? entry.name : `${current.relPath}/${entry.name}`,
          depth: current.depth + 1
        })
      }
    }
  }

  return { roots, incomplete }
}
