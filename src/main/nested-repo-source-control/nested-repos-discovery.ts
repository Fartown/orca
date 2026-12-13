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

/** How far below the scan depth a `.git` marker is still looked for, to prove a repository was missed. */
const DEPTH_EVIDENCE_LEVELS = 2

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
   * The limit the scan reached, or null when no repository is known to be missing: `depth` (a
   * repository was seen below the scan depth), `repos` (the repository cap was reached with
   * candidates left) or `time` (a repository was still queued when the budget ran out).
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

/** A `.git` entry in a directory the scan did not probe: enough to know a repository is there. */
async function hasGitMarker(dirPath: string): Promise<boolean> {
  const marker = await fs.lstat(path.join(dirPath, '.git')).catch(() => null)
  return marker !== null && !marker.isSymbolicLink()
}

async function hasEligibleSubdirectory(dirPath: string): Promise<boolean> {
  return (await readDirectory(dirPath)).some(isEligibleSubdirectory)
}

/** Whether a repository sits within `levels` directory levels below a directory the scan does not expand. */
async function hasRepositoryWithin(
  dirPath: string,
  entries: readonly Dirent[],
  levels: number,
  expired: () => boolean
): Promise<boolean> {
  for (const entry of entries) {
    if (!isEligibleSubdirectory(entry) || expired()) {
      continue
    }
    const childPath = path.join(dirPath, entry.name)
    if (await hasGitMarker(childPath)) {
      return true
    }
    if (levels > 1) {
      const childEntries = await readDirectory(childPath)
      if (await hasRepositoryWithin(childPath, childEntries, levels - 1, expired)) {
        return true
      }
    }
  }
  return false
}

async function anyQueuedIsRepository(queue: readonly QueuedDirectory[]): Promise<boolean> {
  for (const queued of queue) {
    if (await hasGitMarker(queued.dirPath)) {
      return true
    }
  }
  return false
}

/**
 * Bounded breadth-first scan for the Git repositories under a workspace root: the root itself and
 * the repositories nested inside it. Directories are never followed through symlinks and never
 * leave the root. A plain deep source tree costs one directory listing per directory; the extra
 * probing that proves a repository was missed runs only at the depth limit and when the time
 * budget runs out.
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
      if (await anyQueuedIsRepository(queue)) {
        incomplete = 'time'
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
        if (queue.length > 0 || (await hasEligibleSubdirectory(current.dirPath))) {
          incomplete = 'repos'
        }
        break
      }
    }

    const entries = await readDirectory(current.dirPath)
    if (current.depth >= maxDepth) {
      if (await hasRepositoryWithin(current.dirPath, entries, DEPTH_EVIDENCE_LEVELS, expired)) {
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
