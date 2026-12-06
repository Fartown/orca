import { createHash } from 'node:crypto'
import { projectCrossHostGroupingCatalogs } from '../../shared/cross-host-project-sessions/project-equivalence'
import {
  getConnectionExecutionHostId,
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../shared/execution-host/execution-host'
import {
  folderWorkspaceRepoId,
  getFolderWorkspaceWorktreeHostId,
  projectGroupIdFromRepoId
} from '../../shared/folder-workspaces/folder-workspace-worktree'
import type { Repo } from '../../shared/repository/repo-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

function hostOwnsCatalogRow(hostId: string): boolean {
  const host = parseExecutionHostId(hostId)
  return host !== null && host.kind !== 'runtime'
}

export function readOwnProjectSessionCatalog(runtime: OrcaRuntimeService) {
  const projectGroups = runtime
    .listVisibleProjectGroups()
    .filter((group) =>
      hostOwnsCatalogRow(group.executionHostId ?? getConnectionExecutionHostId(group.connectionId))
    )
  const byGroupId = new Map(projectGroups.map((group) => [group.id, group]))
  const repos = runtime
    .listVisibleRepos()
    .filter((repo) => hostOwnsCatalogRow(getRepoExecutionHostId(repo)))
  const folderRepos = new Map<string, Repo>()
  for (const workspace of runtime.listVisibleFolderWorkspaces()) {
    const hostId = getFolderWorkspaceWorktreeHostId(workspace)
    const group = byGroupId.get(workspace.projectGroupId)
    if (!group || !hostOwnsCatalogRow(hostId)) {
      continue
    }
    const id = folderWorkspaceRepoId(group.id)
    const key = JSON.stringify([hostId, id])
    if (!folderRepos.has(key)) {
      folderRepos.set(key, {
        id,
        executionHostId: hostId,
        displayName: group.name,
        projectGroupId: group.id,
        path: workspace.folderPath,
        kind: 'folder',
        addedAt: workspace.createdAt,
        badgeColor: '#6b7280'
      })
    }
  }
  const catalog = projectCrossHostGroupingCatalogs({
    snapshots: [
      {
        endpointHostId: 'local',
        hostLabel: 'local',
        environmentId: null,
        environmentName: null,
        repos: [...repos, ...folderRepos.values()],
        projects: runtime.listProjects(),
        setups: runtime
          .listVisibleProjectHostSetups()
          .filter((setup) => hostOwnsCatalogRow(setup.hostId)),
        projectGroups,
        worktrees: [],
        truncated: false
      }
    ],
    sshTargets: [],
    pairedEnvironments: []
  })[0]!
  const folderGroupIds = new Set(
    catalog.members.map(({ rawRepoId }) => projectGroupIdFromRepoId(rawRepoId))
  )
  return {
    ...catalog,
    folderGroupNames: catalog.folderGroupNames.filter(({ id }) => folderGroupIds.has(id))
  }
}

export function readOwnProjectSessionCatalogVersion(runtime: OrcaRuntimeService) {
  const catalog = readOwnProjectSessionCatalog(runtime)
  const projectSetHash = createHash('sha256').update(JSON.stringify(catalog)).digest('base64url')
  return { ...catalog, projectSetHash }
}

const catalogChanges = new WeakMap<OrcaRuntimeService, { current: AbortController }>()

export function projectSessionCatalogChangeSignal(runtime: OrcaRuntimeService): AbortSignal {
  let changes = catalogChanges.get(runtime)
  if (!changes) {
    const watched = { current: new AbortController() }
    catalogChanges.set(runtime, watched)
    runtime.onClientEvent?.(
      (event) => {
        if (event.type === 'reposChanged') {
          const previous = watched.current
          watched.current = new AbortController()
          previous.abort()
        }
      },
      { consumesTerminalSideEffects: false }
    )
    changes = watched
  }
  return changes.current.signal
}
