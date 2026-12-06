import type { Repo } from '../repository/repo-types'
import type { RuntimeWorktreePsSummary } from '../worktree/catalog/runtime-worktree-contracts'
import type { HostCatalogSnapshot } from './types'

export function makeRepo(
  overrides: Partial<Repo> & Pick<Repo, 'id' | 'path' | 'displayName'>
): Repo {
  return {
    badgeColor: '#3b82f6',
    addedAt: 1000,
    ...overrides
  }
}

export function makeWorktree(
  overrides: Partial<RuntimeWorktreePsSummary> &
    Pick<RuntimeWorktreePsSummary, 'worktreeId' | 'repoId' | 'path' | 'repo'>
): RuntimeWorktreePsSummary {
  return {
    branch: 'main',
    isArchived: false,
    isMainWorktree: true,
    hasHostSidebarActivity: true,
    parentWorktreeId: null,
    childWorktreeIds: [],
    displayName: overrides.repo,
    workspaceStatus: 'active',
    sortOrder: 0,
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    linkedGitLabMR: null,
    linkedGitLabIssue: null,
    comment: '',
    isPinned: false,
    isActive: true,
    unread: false,
    liveTerminalCount: 1,
    hasAttachedPty: true,
    lastOutputAt: 1000,
    preview: '',
    status: 'active',
    agents: [],
    ...overrides
  }
}

export function makeSnapshot(
  overrides: Partial<HostCatalogSnapshot> &
    Pick<HostCatalogSnapshot, 'endpointHostId' | 'hostLabel'>
): HostCatalogSnapshot {
  return {
    environmentId: null,
    environmentName: null,
    repos: [],
    projects: [],
    setups: [],
    projectGroups: [],
    worktrees: [],
    truncated: false,
    ...overrides
  }
}
