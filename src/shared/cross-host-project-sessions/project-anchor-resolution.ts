import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../execution-host/execution-host'
import {
  createWorkspaceCwdContainment,
  isWorkspaceOnCallerFilesystem,
  type ResolveRealPath
} from '../file-access/workspace-cwd-containment'
import {
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from '../file-access/cross-platform-path'
import { parseWslUncPath } from '../file-access/wsl-paths'
import { projectGroupIdFromRepoId } from '../folder-workspaces/folder-workspace-worktree'
import type {
  ManagedHostFoldResolution,
  ScopedRepoEntry,
  ScopedWorktreeEntry
} from './project-selectors'
import type {
  CallerIdentityContext,
  ProjectSessionsMatchSource,
  ProjectSessionsMergeMode
} from './types'

function matchesCallerWslDistro(path: string, callerWslDistro: string | null | undefined): boolean {
  if (!callerWslDistro) {
    return true
  }
  const parsed = parseWslUncPath(path)
  if (!parsed) {
    return true
  }
  return parsed.distro.toLowerCase() === callerWslDistro.toLowerCase()
}

function isRowInCallerPartition(
  rowRawHostId: string,
  callerExecutionHostId: ExecutionHostId
): boolean {
  const parsedCaller = parseExecutionHostId(callerExecutionHostId)
  if (parsedCaller?.kind === 'ssh') {
    return rowRawHostId === callerExecutionHostId
  }
  return rowRawHostId === LOCAL_EXECUTION_HOST_ID
}

type CallerAnchor = { anchorRepo: ScopedRepoEntry; anchorWorktree: ScopedWorktreeEntry | null }

export function locateCallerAnchors(args: {
  caller: CallerIdentityContext
  allWorktrees: readonly ScopedWorktreeEntry[]
  allRepoEntries: readonly ScopedRepoEntry[]
  repoEntryByInternalId: ReadonlyMap<string, ScopedRepoEntry>
  resolveRealPath?: ResolveRealPath
}): CallerAnchor[] {
  if (args.caller.isRemote) {
    return []
  }
  const { caller } = args
  const inCallerScope = (rawHostId: string, path: string): boolean =>
    isRowInCallerPartition(rawHostId, caller.callerExecutionHostId) &&
    matchesCallerWslDistro(path, caller.wslDistro)
  const scopedWorktrees: (CallerAnchor & { anchorWorktree: ScopedWorktreeEntry })[] = []
  for (const worktree of args.allWorktrees) {
    if (!worktree.internalRepoId || !inCallerScope(worktree.rawHostId, worktree.worktree.path)) {
      continue
    }
    const repo = args.repoEntryByInternalId.get(worktree.internalRepoId)
    if (repo) {
      scopedWorktrees.push({ anchorRepo: repo, anchorWorktree: worktree })
    }
  }
  const workspaceIds = new Set(caller.callerWorkspaceIds)
  const identified = scopedWorktrees.filter(({ anchorWorktree }) =>
    workspaceIds.has(anchorWorktree.worktree.worktreeId)
  )
  if (identified.length > 0 || !caller.cwd) {
    return identified
  }
  const contains = createWorkspaceCwdContainment(
    caller.cwd,
    caller.callerExecutionHostId,
    args.resolveRealPath
  )
  const nearest = new Map<string, CallerAnchor>()
  let nearestDepth = -1
  const consider = (anchor: CallerAnchor, path: string) => {
    const matched = contains(
      path,
      isWorkspaceOnCallerFilesystem({ hostId: anchor.anchorRepo.rawHostId })
    )
    if (matched === null || matched.length < nearestDepth) {
      return
    }
    if (matched.length > nearestDepth) {
      nearest.clear()
      nearestDepth = matched.length
    }
    if (!nearest.has(anchor.anchorRepo.internalRepoId)) {
      nearest.set(anchor.anchorRepo.internalRepoId, anchor)
    }
  }
  for (const anchor of scopedWorktrees) {
    consider(anchor, anchor.anchorWorktree.worktree.path)
  }
  for (const anchorRepo of args.allRepoEntries) {
    if (inCallerScope(anchorRepo.rawHostId, anchorRepo.repo.path)) {
      consider({ anchorRepo, anchorWorktree: null }, anchorRepo.repo.path)
    }
  }
  return [...nearest.values()]
}

export function resolveEffectiveAnchorRepo(
  anchorRepo: ScopedRepoEntry | null,
  allRepoEntries: readonly ScopedRepoEntry[],
  fold: ManagedHostFoldResolution
): ScopedRepoEntry | null {
  if (!anchorRepo || !fold.mergedAwayHostIds.has(anchorRepo.rawHostId)) {
    return anchorRepo
  }
  const targetHostKey = anchorRepo.effectiveHostKey
  const sameHostEntries = allRepoEntries.filter(
    (entry) =>
      !fold.mergedAwayHostIds.has(entry.rawHostId) && entry.effectiveHostKey === targetHostKey
  )
  if (projectGroupIdFromRepoId(anchorRepo.rawRepoId)) {
    return sameHostEntries.find((entry) => entry.rawRepoId === anchorRepo.rawRepoId) ?? null
  }
  const sameHostRepos = sameHostEntries.filter(
    (entry) => !projectGroupIdFromRepoId(entry.rawRepoId)
  )
  const anchorPath = checkoutPath(anchorRepo.repo.path)
  const sameCheckout = sameHostRepos.filter(
    (entry) =>
      (entry.authoritativeProjectId === null ||
        anchorRepo.authoritativeProjectId === null ||
        entry.authoritativeProjectId === anchorRepo.authoritativeProjectId) &&
      checkoutPath(entry.repo.path) === anchorPath
  )
  if (sameCheckout.length === 1) {
    return sameCheckout[0]!
  }
  if (!anchorRepo.authoritativeProjectId) {
    return null
  }
  const sameProject = sameHostRepos.filter(
    (entry) => entry.authoritativeProjectId === anchorRepo.authoritativeProjectId
  )
  return sameProject.length === 1 ? sameProject[0]! : null
}

function checkoutPath(path: string): string {
  return normalizeRuntimePathForComparison(resolveRuntimePath(path, path))
}

export function determineMatchSource(args: {
  entry: ScopedRepoEntry
  anchorRepoInternalId: string | null
  referenceProjectId: string | null
  mergeMode: ProjectSessionsMergeMode
}): ProjectSessionsMatchSource {
  if (args.anchorRepoInternalId && args.entry.internalRepoId === args.anchorRepoInternalId) {
    return 'anchor'
  }
  if (args.referenceProjectId && args.entry.authoritativeProjectId === args.referenceProjectId) {
    return 'project_id'
  }
  if (args.mergeMode === 'strict_project_id') {
    return 'project_id'
  }
  return args.mergeMode === 'loose_name' ? 'loose_name' : 'sidebar_name_group'
}
