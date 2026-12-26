import { AsyncLocalStorage } from 'node:async_hooks'
import type { ResolvedWorktreeSnapshot } from '../runtime/workspaces/catalog/runtime-resolved-worktree-cache'

type IncludeProjectMember = (hostId: string, repoId: string) => boolean

// Why call-scoped: concurrent worktree.ps listings from other clients must stay unfiltered.
const projectMemberScope = new AsyncLocalStorage<IncludeProjectMember>()

/** Limits the worktree.ps listing made inside `run` to the paired project members. */
export function withProjectMemberScope<T>(
  include: IncludeProjectMember,
  run: () => Promise<T>
): Promise<T> {
  return projectMemberScope.run(include, run)
}

/** Inside a project-member scope, drops other worktrees before their PTY evidence is read. */
export function includeProjectMember(snapshot: ResolvedWorktreeSnapshot): ResolvedWorktreeSnapshot {
  const include = projectMemberScope.getStore()
  if (!include) {
    return snapshot
  }
  const worktrees = snapshot.worktrees.filter((worktree) => {
    const hostId = worktree.identity?.executionHostId ?? worktree.hostId
    return hostId !== undefined && include(hostId, worktree.repoId)
  })
  return { ...snapshot, worktrees }
}

/** Folder workspaces and metadata-hosted rows never pass the worktree filter; drop them here. */
export function projectMemberRows<T extends { hostId?: string; repoId: string }>(
  rows: Map<string, T>
): Map<string, T> {
  const include = projectMemberScope.getStore()
  if (include) {
    for (const [key, { hostId, repoId }] of rows) {
      if (!hostId || !include(hostId, repoId)) {
        rows.delete(key)
      }
    }
  }
  return rows
}
