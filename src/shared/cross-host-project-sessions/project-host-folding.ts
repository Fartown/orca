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
import { applyInheritedProjectGroups } from '../project/groups/project-group-inheritance'
import {
  getProjectIdentityKey,
  projectHostSetupProjectionFromRepos
} from '../project/host-setup/project-host-setup-projection'
import type { Project, ProjectHostSetup } from '../project/project-types'
import type { Repo } from '../repository/repo-types'
import type {
  ProjectSectionProject,
  ProjectSectionRepo,
  ProjectSectionSetup
} from '../sidebar-list/sections/project-grouping-index'
import type { RuntimeWorktreePsSummary } from '../worktree/catalog/runtime-worktree-contracts'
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
  modelProjects: Map<string, ProjectSectionProject>
  modelSetups: ProjectSectionSetup[]
  modelRepoMap: Map<string, ProjectSectionRepo>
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
  const modelProjects = new Map<string, ProjectSectionProject>()
  const modelSetups: ProjectSectionSetup[] = []
  const modelRepoMap = new Map<string, ProjectSectionRepo>()
  const previousGroupSources: Repo[] = []

  for (const snapshot of snapshots) {
    const currentGroupSources: Repo[] = []
    const repoByRawId = new Map(snapshot.repos.map((r) => [r.id, r]))
    const projection =
      snapshot.projects.length > 0 && snapshot.setups.length > 0
        ? { projects: snapshot.projects, setups: snapshot.setups }
        : projectHostSetupProjectionFromRepos(snapshot.repos)
    const projectByRawId = new Map<string, Project>(projection.projects.map((p) => [p.id, p]))
    const setupByRawRepoId = new Map<string, ProjectHostSetup>(
      projection.setups.map((s) => [s.repoId, s])
    )

    for (const repo of snapshot.repos) {
      const setup = setupByRawRepoId.get(repo.id)
      const executionHostId =
        snapshot.endpointHostId === LOCAL_EXECUTION_HOST_ID
          ? getRepoExecutionHostId(repo)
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

      const groupingHostId =
        parseExecutionHostId(effectiveHostId)?.id ?? toRuntimeExecutionHostId(effectiveHostId)
      const groupingExecutionHostId =
        effectiveHostKey === effectiveHostId ? groupingHostId : executionHostId
      modelRepoMap.set(internalRepoId, {
        id: internalRepoId,
        displayName: repo.displayName,
        path: repo.path,
        addedAt: repo.addedAt,
        projectGroupId: repo.projectGroupId,
        connectionId: effectiveHostId.startsWith('ssh:') ? effectiveHostId.slice(4) : null,
        executionHostId: groupingExecutionHostId
      })
      if (folderGroupId) {
        continue
      }

      const displayName = rawProject?.displayName ?? setup?.displayName ?? repo.displayName
      if (!modelProjects.has(scopedProjectId)) {
        modelProjects.set(scopedProjectId, { id: scopedProjectId, displayName })
      }
      currentGroupSources.push({ ...repo, id: internalRepoId })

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
        executionHostId: groupingExecutionHostId
      })
    }

    const inheritedGroupSources = applyInheritedProjectGroups(
      previousGroupSources,
      currentGroupSources
    )
    for (const repo of inheritedGroupSources) {
      const modelRepo = modelRepoMap.get(repo.id)
      if (modelRepo) {
        modelRepo.projectGroupId = repo.projectGroupId
      }
    }
    previousGroupSources.push(
      ...inheritedGroupSources.filter((repo) => repo.projectGroupId !== undefined)
    )

    for (const wt of snapshot.worktrees) {
      const executionHostId = resolveWorktreeExecutionHost(
        snapshot,
        wt,
        repoByRawId.get(wt.repoId),
        setupByRawRepoId.get(wt.repoId)
      )
      const host = scopeCatalogHost(snapshot, executionHostId, fold, sshNameByHostId)
      const { rawHostId, effectiveHostId, effectiveHostKey } = host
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
          const groupingHostId =
            parseExecutionHostId(effectiveHostId)?.id ?? toRuntimeExecutionHostId(effectiveHostId)
          const groupingExecutionHostId =
            effectiveHostKey === effectiveHostId ? groupingHostId : executionHostId
          modelRepoMap.set(internalRepoId, {
            id: internalRepoId,
            displayName: syntheticRepo.displayName,
            path: wt.path,
            executionHostId: groupingExecutionHostId
          })
          // Known Folder Workspaces use native lanes outside the sidebar project-name index.
          if (!parentGroupId) {
            const scopedProjectId = encodeInternalKey(rawHostId, syntheticRawProjectId)
            modelProjects.set(scopedProjectId, {
              id: scopedProjectId,
              displayName: syntheticRepo.displayName
            })
            modelSetups.push({
              id: encodeInternalKey(rawHostId, `setup:${wt.repoId}`),
              projectId: scopedProjectId,
              hostId: groupingHostId,
              repoId: internalRepoId,
              path: wt.path,
              displayName: syntheticRepo.displayName,
              setupMethod: 'imported-existing-folder',
              kind: 'folder',
              executionHostId: groupingExecutionHostId
            })
          }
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

  return {
    allRepoEntries,
    repoEntryByInternalId,
    allWorktrees,
    modelProjects,
    modelSetups,
    modelRepoMap
  }
}
