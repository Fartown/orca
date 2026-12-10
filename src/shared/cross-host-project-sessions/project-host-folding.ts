import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId,
  getRepoSshConnectionId,
  getWorktreeExecutionHostId,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  toSshExecutionHostId,
  type ExecutionHostId
} from '../execution-host/execution-host'
import { authorityKey } from '../execution-host/host-authority'
import { projectGroupIdFromRepoId } from '../folder-workspaces/folder-workspace-worktree'
import {
  getProjectIdentityKey,
  projectHostSetupProjectionFromRepos
} from '../project/host-setup/project-host-setup-projection'
import type { Project, ProjectHostSetup } from '../project/project-types'
import type { Repo } from '../repository/repo-types'
import {
  getProjectSurfacesRequiringSetupGroups,
  isCheckoutScopedProjectSetup,
  type ProjectSectionSetup
} from '../sidebar-list/sections/project-grouping-index'
import type { RuntimeWorktreePsSummary } from '../worktree/catalog/runtime-worktree-contracts'
import type { ProjectGroupingCatalog, ProjectGroupingMember } from './project-grouping-catalog'
import {
  encodeInternalKey,
  isLocalSyntheticProjectId,
  type ManagedHostFoldResolution,
  type ScopedRepoEntry,
  type ScopedWorktreeEntry
} from './project-selectors'
import type { HostCatalogSnapshot, SshTargetSnapshot } from './types'

function resolvePairedRepoExecutionHost(
  repo: Repo | undefined,
  setup: ProjectHostSetup | undefined
): ExecutionHostId {
  const setupTarget =
    setup &&
    getRepoSshConnectionId({
      executionHostId: setup.executionHostId ?? setup.hostId,
      connectionId: setup.connectionId
    })
  const target = setupTarget ?? getRepoSshConnectionId(repo ?? {})
  return target ? toSshExecutionHostId(target) : LOCAL_EXECUTION_HOST_ID
}

function scopeCatalogHost(
  snapshot: HostCatalogSnapshot,
  executionHostId: ExecutionHostId,
  fold: ManagedHostFoldResolution,
  sshNameByHostId: ReadonlyMap<string, string>
) {
  const { endpointHostId } = snapshot
  const paired = endpointHostId !== LOCAL_EXECUTION_HOST_ID
  const executionHost = parseExecutionHostId(executionHostId)
  const nested = paired && executionHost?.kind === 'ssh' ? executionHost : null
  const endpoint = parseExecutionHostId(endpointHostId)
  const rawHostId = nested
    ? authorityKey({
        endpoint: {
          kind: 'environment',
          environmentId: endpoint?.kind === 'runtime' ? endpoint.environmentId : endpointHostId
        },
        at: toSshExecutionHostId(nested.targetId)
      })
    : paired
      ? endpointHostId
      : executionHostId
  const effectiveHostId =
    fold.foldedToHostId.get(rawHostId) ?? (nested ? endpointHostId : rawHostId)

  return {
    endpointHostId,
    rawHostId,
    effectiveHostId,
    effectiveHostKey: nested ? rawHostId : effectiveHostId,
    hostLabel:
      fold.labelOverrideByHostId.get(effectiveHostId) ??
      sshNameByHostId.get(effectiveHostId) ??
      snapshot.hostLabel,
    environmentId: effectiveHostId === endpointHostId ? snapshot.environmentId : null,
    environmentName: effectiveHostId === endpointHostId ? snapshot.environmentName : null,
    unsavedRemote: Boolean(snapshot.unsavedRemote)
  }
}

function resolveWorktreeExecutionHost(
  snapshot: HostCatalogSnapshot,
  worktree: RuntimeWorktreePsSummary,
  repo: Repo | undefined,
  setup: ProjectHostSetup | undefined
): ExecutionHostId {
  if (snapshot.endpointHostId === LOCAL_EXECUTION_HOST_ID) {
    return getWorktreeExecutionHostId(worktree, repo)
  }
  return worktree.hostId ?? resolvePairedRepoExecutionHost(repo, setup)
}

export type ScopedCatalogCollection = {
  allRepoEntries: ScopedRepoEntry[]
  repoEntryByInternalId: Map<string, ScopedRepoEntry>
  allWorktrees: ScopedWorktreeEntry[]
  groupingCatalogs: ProjectGroupingCatalog[]
}

export function collectScopedCatalogSnapshots(args: {
  snapshots: readonly HostCatalogSnapshot[]
  sshTargets: readonly SshTargetSnapshot[]
  fold: ManagedHostFoldResolution
}): ScopedCatalogCollection {
  const { snapshots, sshTargets, fold } = args
  const sshNameByHostId = new Map<string, string>(
    sshTargets.map((target) => [toSshExecutionHostId(target.id), target.name])
  )

  const allRepoEntries: ScopedRepoEntry[] = []
  const repoEntryByInternalId = new Map<string, ScopedRepoEntry>()
  const allWorktrees: ScopedWorktreeEntry[] = []
  const modelSetups: ProjectSectionSetup[] = []
  const groupingCatalogs: ProjectGroupingCatalog[] = []

  for (const snapshot of snapshots) {
    const members: ProjectGroupingMember[] = []
    groupingCatalogs.push({
      members,
      folderGroupNames: snapshot.projectGroups.map(({ id, name }) => ({ id, name }))
    })
    const repoByRawId = new Map(snapshot.repos.map((r) => [r.id, r]))
    const projection =
      snapshot.projects.length > 0 && snapshot.setups.length > 0
        ? { projects: snapshot.projects, setups: snapshot.setups }
        : projectHostSetupProjectionFromRepos(snapshot.repos)
    const projectByRawId = new Map<string, Project>(projection.projects.map((p) => [p.id, p]))
    const setupByOwnedRepoId = new Map<string, ProjectHostSetup>(
      projection.setups.map((setup) => [encodeInternalKey(setup.hostId, setup.repoId), setup])
    )

    for (const repo of snapshot.repos) {
      const repoExecutionHostId = getRepoExecutionHostId(repo)
      const setup = setupByOwnedRepoId.get(encodeInternalKey(repoExecutionHostId, repo.id))
      const executionHostId =
        snapshot.endpointHostId === LOCAL_EXECUTION_HOST_ID
          ? repoExecutionHostId
          : resolvePairedRepoExecutionHost(repo, setup)
      const host = scopeCatalogHost(snapshot, executionHostId, fold, sshNameByHostId)
      const { rawHostId, effectiveHostId, effectiveHostKey } = host
      const internalRepoId = encodeInternalKey(rawHostId, repo.id)
      const rawProject = setup ? projectByRawId.get(setup.projectId) : undefined
      const folderGroupId = projectGroupIdFromRepoId(repo.id)
      const rawProjectId = folderGroupId
        ? repo.id
        : (setup?.projectId ?? rawProject?.id ?? getProjectIdentityKey(repo))
      const isSynthetic = isLocalSyntheticProjectId(rawProjectId)
      const authoritativeProjectId = isSynthetic ? null : rawProjectId
      const scopedProjectId = isSynthetic
        ? encodeInternalKey(rawHostId, rawProjectId)
        : rawProjectId
      const isFolderWorkspace =
        folderGroupId !== null ||
        setup?.kind === 'folder' ||
        rawProjectId.startsWith('folder:') ||
        rawProjectId.startsWith('folder-workspace:')

      const scopedEntry: ScopedRepoEntry = {
        ...host,
        internalRepoId,
        rawRepoId: repo.id,
        repo,
        rawProjectId,
        authoritativeProjectId,
        isFolderWorkspace
      }
      allRepoEntries.push(scopedEntry)
      repoEntryByInternalId.set(internalRepoId, scopedEntry)

      if (fold.mergedAwayHostIds.has(rawHostId)) {
        continue
      }

      members.push({
        rawHostId,
        rawRepoId: repo.id,
        rawProjectId,
        authoritativeProjectId,
        inheritanceProjectId: folderGroupId ? null : getProjectIdentityKey(repo),
        repoDisplayName: repo.displayName,
        projectDisplayName: rawProject?.displayName ?? setup?.displayName ?? repo.displayName,
        projectGroupId: repo.projectGroupId,
        protectedCheckout: false
      })
      if (folderGroupId) {
        continue
      }

      const groupingHostId =
        parseExecutionHostId(effectiveHostId)?.id ?? toRuntimeExecutionHostId(effectiveHostId)
      modelSetups.push({
        id: encodeInternalKey(rawHostId, setup?.id ?? `setup:${repo.id}`),
        projectId: scopedProjectId,
        hostId: groupingHostId,
        repoId: internalRepoId,
        path: setup?.path ?? repo.path,
        displayName: setup?.displayName ?? repo.displayName,
        setupMethod: setup?.setupMethod ?? 'imported-existing-folder',
        ...(setup?.kind ? { kind: setup.kind } : {}),
        ...(effectiveHostId.startsWith('ssh:') ? { connectionId: effectiveHostId.slice(4) } : {}),
        executionHostId: effectiveHostKey === effectiveHostId ? groupingHostId : executionHostId
      })
    }

    for (const wt of snapshot.worktrees) {
      const repo = repoByRawId.get(wt.repoId)
      const setup =
        repo && setupByOwnedRepoId.get(encodeInternalKey(getRepoExecutionHostId(repo), repo.id))
      const executionHostId = resolveWorktreeExecutionHost(snapshot, wt, repo, setup)
      const host = scopeCatalogHost(snapshot, executionHostId, fold, sshNameByHostId)
      const { rawHostId } = host
      const internalRepoId = encodeInternalKey(rawHostId, wt.repoId)

      if (
        !repoEntryByInternalId.has(internalRepoId) &&
        (wt.workspaceKind === 'folder-workspace' || wt.worktreeId.startsWith('folder:'))
      ) {
        const parentGroupId = projectGroupIdFromRepoId(wt.repoId)
        const syntheticRawProjectId = parentGroupId ? wt.repoId : `folder:${wt.worktreeId}`
        const syntheticRepo: Repo = {
          id: wt.repoId,
          path: wt.path,
          displayName: wt.repo || wt.displayName || wt.worktreeId,
          badgeColor: '#6b7280',
          addedAt: 0,
          ...(parentGroupId ? { projectGroupId: parentGroupId } : {})
        }
        const syntheticEntry: ScopedRepoEntry = {
          ...host,
          internalRepoId,
          rawRepoId: wt.repoId,
          repo: syntheticRepo,
          rawProjectId: syntheticRawProjectId,
          authoritativeProjectId: null,
          isFolderWorkspace: true
        }
        allRepoEntries.push(syntheticEntry)
        repoEntryByInternalId.set(internalRepoId, syntheticEntry)

        if (!fold.mergedAwayHostIds.has(rawHostId)) {
          members.push({
            rawHostId,
            rawRepoId: wt.repoId,
            rawProjectId: syntheticRawProjectId,
            authoritativeProjectId: null,
            inheritanceProjectId: null,
            repoDisplayName: syntheticRepo.displayName,
            projectDisplayName: syntheticRepo.displayName,
            protectedCheckout: false
          })
        }
      }

      allWorktrees.push({
        ...host,
        worktree: wt,
        internalRepoId: repoEntryByInternalId.has(internalRepoId) ? internalRepoId : null,
        rawRepoId: wt.repoId,
        truncated: snapshot.truncated,
        durationMs: snapshot.durationMs
      })
    }
  }

  const protection = {
    groupingSettings: undefined,
    legacySplitSurfaceKeys: getProjectSurfacesRequiringSetupGroups(modelSetups)
  }
  const protectedRepoIds = new Set(
    modelSetups
      .filter((setup) => isCheckoutScopedProjectSetup(setup, protection))
      .map((setup) => setup.repoId)
  )
  for (const { members } of groupingCatalogs) {
    for (const member of members) {
      member.protectedCheckout = protectedRepoIds.has(
        encodeInternalKey(member.rawHostId, member.rawRepoId)
      )
    }
  }

  return {
    allRepoEntries,
    repoEntryByInternalId,
    allWorktrees,
    groupingCatalogs
  }
}
