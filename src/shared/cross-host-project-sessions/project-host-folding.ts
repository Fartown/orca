import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId,
  getWorktreeExecutionHostId,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  toSshExecutionHostId
} from '../execution-host/execution-host'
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

function resolveRawRepoHostId(snapshot: HostCatalogSnapshot, repo: Repo): string {
  if (snapshot.endpointHostId !== LOCAL_EXECUTION_HOST_ID) {
    return snapshot.endpointHostId
  }
  return getRepoExecutionHostId(repo)
}

function resolveRawWorktreeHostId(
  snapshot: HostCatalogSnapshot,
  wt: RuntimeWorktreePsSummary,
  repoByRawId: ReadonlyMap<string, Repo>
): string {
  if (snapshot.endpointHostId !== LOCAL_EXECUTION_HOST_ID) {
    return snapshot.endpointHostId
  }
  return getWorktreeExecutionHostId(wt, repoByRawId.get(wt.repoId))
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
      const rawHostId = resolveRawRepoHostId(snapshot, repo)
      const effectiveHostId = fold.foldedToHostId.get(rawHostId) ?? rawHostId
      const hostLabel =
        fold.labelOverrideByHostId.get(effectiveHostId) ??
        sshNameByHostId.get(effectiveHostId) ??
        snapshot.hostLabel

      const internalRepoId = encodeInternalKey(rawHostId, repo.id)
      const setup = setupByOwnedRepoId.get(encodeInternalKey(getRepoExecutionHostId(repo), repo.id))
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
        internalRepoId,
        rawRepoId: repo.id,
        endpointHostId: snapshot.endpointHostId,
        rawHostId,
        effectiveHostId,
        hostLabel,
        environmentId: effectiveHostId === snapshot.endpointHostId ? snapshot.environmentId : null,
        environmentName:
          effectiveHostId === snapshot.endpointHostId ? snapshot.environmentName : null,
        unsavedRemote: Boolean(snapshot.unsavedRemote),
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
        executionHostId: groupingHostId
      })
    }

    for (const wt of snapshot.worktrees) {
      const rawHostId = resolveRawWorktreeHostId(snapshot, wt, repoByRawId)
      const effectiveHostId = fold.foldedToHostId.get(rawHostId) ?? rawHostId
      const hostLabel =
        fold.labelOverrideByHostId.get(effectiveHostId) ??
        sshNameByHostId.get(effectiveHostId) ??
        snapshot.hostLabel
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
          internalRepoId,
          rawRepoId: wt.repoId,
          endpointHostId: snapshot.endpointHostId,
          rawHostId,
          effectiveHostId,
          hostLabel,
          environmentId:
            effectiveHostId === snapshot.endpointHostId ? snapshot.environmentId : null,
          environmentName:
            effectiveHostId === snapshot.endpointHostId ? snapshot.environmentName : null,
          unsavedRemote: Boolean(snapshot.unsavedRemote),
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
        worktree: wt,
        endpointHostId: snapshot.endpointHostId,
        rawHostId,
        effectiveHostId,
        hostLabel,
        environmentId: effectiveHostId === snapshot.endpointHostId ? snapshot.environmentId : null,
        environmentName:
          effectiveHostId === snapshot.endpointHostId ? snapshot.environmentName : null,
        unsavedRemote: Boolean(snapshot.unsavedRemote),
        internalRepoId: repoEntryByInternalId.has(internalRepoId) ? internalRepoId : null,
        rawRepoId: wt.repoId,
        truncated: snapshot.truncated,
        durationMs: snapshot.durationMs
      })
    }
  }

  const protection = {
    surfaceKeysRequiringSetupGroups: getProjectSurfacesRequiringSetupGroups(modelSetups)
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
