import type { Dirent } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { DiscoveredGitRepoRoot } from '../../../../shared/project/source-control/multi-repo-source-control-types'
import { isCanonicalPathContained } from '../task-folder/task-folder-symlink'

export type NestedGitDiscoveryOptions = {
  /** Maximum directory depth below workspaceRoot to scan (default: 2). */
  maxDepth?: number
  /** Maximum repositories returned (default: 32). */
  maxRepos?: number
  /** Forward-slash relative paths to skip (e.g. `vendor/big`). */
  ignoreRelativePaths?: readonly string[]
  /** Canonical authorized roots that `.git` `gitdir:` pointer files may target (e.g. linked worktrees). */
  authorizedRoots?: readonly string[]
  /** Wall-clock budget for the whole scan; the scan stops early and reports `time` once it is exceeded. */
  timeoutMs?: number
  /**
   * Called once with the first limit the scan reached: `depth` (a repository was seen below the scan
   * depth), `repos` (the repository cap was reached with candidates left) or `time`. Never called for
   * a complete result.
   */
  onIncomplete?: (reason: 'depth' | 'repos' | 'time') => void
}

const DEFAULT_SKIP_DIRS = new Set([
  '.git',
  '.orca',
  '.next',
  '.nuxt',
  '.turbo',
  '.venv',
  'venv',
  'node_modules',
  'dist',
  'build',
  'out',
  'target',
  '__pycache__'
])

function normalizeRel(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
}

function isEligibleSubdirectory(
  entry: Dirent,
  parentRelPath: string,
  ignoreSet: ReadonlySet<string>
): boolean {
  if (!entry.isDirectory() || entry.isSymbolicLink() || DEFAULT_SKIP_DIRS.has(entry.name)) {
    return false
  }
  const nextRel = parentRelPath === '.' ? entry.name : `${parentRelPath}/${entry.name}`
  return !ignoreSet.has(nextRel)
}

async function readDirectoryEntries(dirPath: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dirPath, { withFileTypes: true })
  } catch {
    return []
  }
}

/** Whether a directory the scan does not expand still holds subdirectories that could be repositories. */
async function hasEligibleSubdirectory(
  dirPath: string,
  relPath: string,
  ignoreSet: ReadonlySet<string>
): Promise<boolean> {
  const entries = await readDirectoryEntries(dirPath)
  return entries.some((entry) => isEligibleSubdirectory(entry, relPath, ignoreSet))
}

/**
 * Whether a repository sits directly below a directory the scan does not expand. Only the `.git`
 * entry is probed (one lstat per subdirectory), so a deep source tree is not reported as incomplete
 * unless a repository is actually known to be missing.
 */
async function hasGitMarkerBelow(
  dirPath: string,
  relPath: string,
  ignoreSet: ReadonlySet<string>
): Promise<boolean> {
  const entries = await readDirectoryEntries(dirPath)
  for (const entry of entries) {
    if (!isEligibleSubdirectory(entry, relPath, ignoreSet)) {
      continue
    }
    const marker = await fs.lstat(path.join(dirPath, entry.name, '.git')).catch(() => null)
    if (marker && !marker.isSymbolicLink()) {
      return true
    }
  }
  return false
}

async function probeGitMarker(
  dirPath: string,
  canonicalRoot: string,
  authorizedRoots?: readonly string[]
): Promise<'dir' | 'file' | null> {
  try {
    const gitEntryPath = path.join(dirPath, '.git')
    const stat = await fs.lstat(gitEntryPath)
    if (stat.isSymbolicLink()) {
      return null
    }
    if (stat.isDirectory()) {
      const headStat = await fs.lstat(path.join(gitEntryPath, 'HEAD')).catch(() => null)
      if (!headStat || headStat.isSymbolicLink() || !headStat.isFile()) {
        return null
      }
      return 'dir'
    }
    if (stat.isFile()) {
      const raw = await fs.readFile(gitEntryPath, 'utf8')
      const match = /^gitdir:\s*(.+)$/m.exec(raw)
      const targetRaw = match?.[1]?.trim()
      if (!targetRaw) {
        return null
      }
      const resolvedTarget = path.resolve(dirPath, targetRaw)
      const canonicalTarget = await fs.realpath(resolvedTarget).catch(() => null)
      if (!canonicalTarget) {
        return null
      }
      const insideWorkspace = isCanonicalPathContained(canonicalTarget, canonicalRoot)
      const insideAuthorized = authorizedRoots
        ? authorizedRoots.some((root) => isCanonicalPathContained(canonicalTarget, root))
        : canonicalTarget.includes(`${path.sep}.git${path.sep}worktrees${path.sep}`)
      if (!insideWorkspace && !insideAuthorized) {
        return null
      }
      return 'file'
    }
    return null
  } catch {
    return null
  }
}

/** Discover Git repositories (both `.git` dirs and `.git` worktree/submodule files) inside a workspace folder
 * using bounded async BFS so large monorepo/nested-repo trees stay fast and predictable. */
export async function discoverNestedGitRoots(
  workspaceRoot: string,
  options: NestedGitDiscoveryOptions = {}
): Promise<DiscoveredGitRepoRoot[]> {
  // Resolve the root itself (a folder workspace may be registered via a symlink path) while still
  // refusing symlinked subdirectories during traversal so discovery never escapes `canonicalRoot`.
  const canonicalRoot = await fs.realpath(workspaceRoot).catch(() => null)
  if (!canonicalRoot) {
    return []
  }
  const rootStat = await fs.stat(canonicalRoot).catch(() => null)
  if (!rootStat || !rootStat.isDirectory()) {
    return []
  }

  const maxDepth = Math.max(0, Math.min(options.maxDepth ?? 2, 6))
  const maxRepos = Math.max(1, Math.min(options.maxRepos ?? 32, 128))
  const ignoreSet = new Set(
    (options.ignoreRelativePaths ?? []).map(normalizeRel).filter((entry) => entry.length > 0)
  )

  const results: DiscoveredGitRepoRoot[] = []
  const queue: { dirPath: string; relPath: string; depth: number }[] = [
    { dirPath: workspaceRoot, relPath: '.', depth: 0 }
  ]
  const deadline =
    options.timeoutMs && options.timeoutMs > 0 ? Date.now() + options.timeoutMs : null
  let reportedIncomplete = false
  const reportIncomplete = (reason: 'depth' | 'repos' | 'time'): void => {
    if (reportedIncomplete) {
      return
    }
    reportedIncomplete = true
    options.onIncomplete?.(reason)
  }

  while (queue.length > 0 && results.length < maxRepos) {
    if (deadline !== null && Date.now() >= deadline) {
      reportIncomplete('time')
      break
    }
    const current = queue.shift()!
    if (current.relPath !== '.' && ignoreSet.has(current.relPath)) {
      continue
    }
    const currentReal = await fs.realpath(current.dirPath).catch(() => null)
    if (!currentReal || !isCanonicalPathContained(currentReal, canonicalRoot)) {
      continue
    }

    const marker = await probeGitMarker(current.dirPath, canonicalRoot, options.authorizedRoots)
    if (marker) {
      results.push({
        rootPath: current.dirPath,
        relativePath: current.relPath,
        displayName: path.basename(current.dirPath),
        isWorktreeOrSubmodule: marker === 'file'
      })
      if (results.length >= maxRepos) {
        if (
          queue.length > 0 ||
          (await hasEligibleSubdirectory(current.dirPath, current.relPath, ignoreSet))
        ) {
          reportIncomplete('repos')
        }
        break
      }
    }

    if (current.depth >= maxDepth) {
      if (await hasGitMarkerBelow(current.dirPath, current.relPath, ignoreSet)) {
        reportIncomplete('depth')
      }
      continue
    }

    const entries = await readDirectoryEntries(current.dirPath)
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (!isEligibleSubdirectory(entry, current.relPath, ignoreSet)) {
        continue
      }
      const nextRel = current.relPath === '.' ? entry.name : `${current.relPath}/${entry.name}`
      queue.push({
        dirPath: path.join(current.dirPath, entry.name),
        relPath: nextRel,
        depth: current.depth + 1
      })
    }
  }

  return results
}
