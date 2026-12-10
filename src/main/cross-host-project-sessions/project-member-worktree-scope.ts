import { AsyncLocalStorage } from 'node:async_hooks'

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

export function projectMemberWorktrees<
  T extends { repoId: string; hostId?: string; identity?: { executionHostId?: string } }
>(worktrees: T[]): T[] {
  const include = projectMemberScope.getStore()
  if (!include) {
    return worktrees
  }
  return worktrees.filter((worktree) => {
    const hostId = worktree.identity?.executionHostId ?? worktree.hostId
    return hostId !== undefined && include(hostId, worktree.repoId)
  })
}

export function dropNonProjectMemberRows(
  rows: Map<string, { hostId?: string; repoId: string }>
): void {
  const include = projectMemberScope.getStore()
  if (!include) {
    return
  }
  for (const [key, { hostId, repoId }] of rows) {
    if (!hostId || !include(hostId, repoId)) {
      rows.delete(key)
    }
  }
}
