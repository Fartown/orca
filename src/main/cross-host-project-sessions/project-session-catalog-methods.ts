import { createHash, randomUUID } from 'node:crypto'
import { BoundedMap } from '../../shared/collections/bounded-map'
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
import { ProjectSessionCatalogParams } from '../../shared/rpc-contract/project-session-catalog-params'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { defineMethod } from '../runtime/rpc/core'
import { requireRuntimePairing } from '../runtime/rpc/methods/orchestration/federation/peer-mail-methods'

const listenerTokens = new WeakMap<
  OrcaRuntimeService,
  BoundedMap<string, { binding: string; token: string }>
>()

function tokenFor(runtime: OrcaRuntimeService, listenerId: string, binding: string): string {
  let tokens = listenerTokens.get(runtime)
  if (!tokens) {
    tokens = new BoundedMap({ maxEntries: 1_024 })
    listenerTokens.set(runtime, tokens)
  }
  const current = tokens.get(listenerId)
  if (current?.binding === binding) {
    return current.token
  }
  const token = randomUUID()
  tokens.set(listenerId, { binding, token })
  return token
}

function hostOwnsCatalogRow(hostId: string): boolean {
  const host = parseExecutionHostId(hostId)
  return host !== null && host.kind !== 'runtime'
}

function readOwnCatalog(runtime: OrcaRuntimeService) {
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

export const PROJECT_SESSION_CATALOG_METHODS = [
  defineMethod({
    name: 'projectSessions.getProjectCatalog',
    permission: 'workspace',
    share: 'not-shared',
    params: ProjectSessionCatalogParams,
    handler: (params, ctx) => {
      const fingerprint = requireRuntimePairing(ctx)
      if (!ctx.pairedDeviceId || !ctx.connectionId) {
        throw new OrchestrationError(
          'mail_requires_server_pairing',
          'An authenticated runtime connection is required.'
        )
      }
      const catalog = readOwnCatalog(ctx.runtime)
      const projectSetHash = createHash('sha256')
        .update(JSON.stringify(catalog))
        .digest('base64url')
      const listener = JSON.stringify([ctx.pairedDeviceId, params.installationId])
      const binding = JSON.stringify([fingerprint, ctx.connectionId, params.instanceId])
      const listenerToken = tokenFor(ctx.runtime, listener, binding)
      return { ...catalog, projectSetHash, listenerToken }
    }
  })
]
