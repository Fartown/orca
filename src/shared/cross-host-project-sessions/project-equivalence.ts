import type { ResolveRealPath } from '../file-access/workspace-cwd-containment'
import {
  buildProjectGroupingIndex,
  type ProjectSectionModel
} from '../sidebar-list/sections/project-grouping-index'
import {
  determineMatchSource,
  locateCallerAnchors,
  resolveEffectiveAnchorRepo
} from './project-anchor-resolution'
import { collectScopedCatalogSnapshots } from './project-host-folding'
import { buildLogicalProjectGroups } from './project-logical-groups'
import { resolveManagedHostFolding } from './project-managed-host-folding'
import {
  encodeHostCheckoutSelector,
  encodeHostProjectSelector,
  encodeProjectDefaultSelector,
  isLocalSyntheticProjectId,
  ProjectEquivalenceError,
  selectGroupByExternalSelector,
  throwAmbiguousProject,
  type ManagedHostFoldResolution,
  type ResolvedProjectSelection,
  type ScopedRepoEntry,
  type ScopedWorktreeEntry
} from './project-selectors'
import type {
  CallerIdentityContext,
  HostCatalogSnapshot,
  PairedEnvironmentDescriptor,
  ProjectSessionsMatchSource,
  ProjectSessionsMergeMode,
  SshTargetSnapshot
} from './types'

export {
  encodeHostCheckoutSelector,
  encodeHostProjectSelector,
  encodeProjectDefaultSelector,
  isLocalSyntheticProjectId,
  ProjectEquivalenceError,
  resolveManagedHostFolding,
  type ManagedHostFoldResolution,
  type ResolvedProjectSelection,
  type ScopedRepoEntry,
  type ScopedWorktreeEntry
}

/**
 * Resolves the target project across all fetched host snapshots, honoring:
 * 1. Original host-partition caller anchor matching (before managed SSH folding);
 * 2. Managed SSH <-> runtime:<envId> folding using ssh.getState relay status;
 * 3. Six-field host-scoped internal key pre-encoding (zero cross-host repo.id collision);
 * 4. Three-level equivalence (authoritative projectId > sidebar_name_group > loose_name);
 * 5. Printable, reversible, globally unique external project selectors (`host-checkout:`,
 *    `project-default:`, `host-project:`, bare `projectId`).
 */
export function resolveCrossHostProjectEquivalence(args: {
  snapshots: readonly HostCatalogSnapshot[]
  sshTargets: readonly SshTargetSnapshot[]
  pairedEnvironments: readonly PairedEnvironmentDescriptor[]
  caller: CallerIdentityContext
  projectSelector?: string | null
  mergeMode: ProjectSessionsMergeMode
  resolveRealPath?: ResolveRealPath
}): ResolvedProjectSelection {
  const fold = resolveManagedHostFolding({
    snapshots: args.snapshots,
    sshTargets: args.sshTargets,
    pairedEnvironments: args.pairedEnvironments
  })

  const {
    allRepoEntries,
    repoEntryByInternalId,
    allWorktrees,
    modelProjects,
    modelSetups,
    modelRepoMap
  } = collectScopedCatalogSnapshots({
    snapshots: args.snapshots,
    sshTargets: args.sshTargets,
    fold
  })

  const sectionModel: ProjectSectionModel = {
    projects: [...modelProjects.values()],
    projectHostSetups: modelSetups
  }
  const groupingIndex = buildProjectGroupingIndex(sectionModel, modelRepoMap)

  const activeRepoEntries = allRepoEntries.filter(
    (entry) => !fold.mergedAwayHostIds.has(entry.rawHostId)
  )
  const rawGroups = buildLogicalProjectGroups({
    activeRepoEntries,
    modelRepoMap,
    groupingIndex,
    folderGroupNames: new Map(
      args.snapshots.flatMap((snapshot) =>
        snapshot.projectGroups.map((group) => [group.id, group.name])
      )
    ),
    mergeMode: args.mergeMode
  })

  const selector = args.projectSelector?.trim()
  const groupsByRepo = new Map(
    rawGroups.flatMap((group) =>
      group.entries.map((entry) => [entry.internalRepoId, group] as const)
    )
  )
  const anchors = locateCallerAnchors({
    caller: args.caller,
    allWorktrees,
    allRepoEntries,
    repoEntryByInternalId,
    resolveRealPath: args.resolveRealPath
  }).flatMap((anchor) => {
    const effectiveRepo = resolveEffectiveAnchorRepo(anchor.anchorRepo, allRepoEntries, fold)
    const group = effectiveRepo && groupsByRepo.get(effectiveRepo.internalRepoId)
    return group && effectiveRepo ? [{ ...anchor, effectiveRepo, group }] : []
  })
  if (!selector) {
    const anchoredGroups = [...new Set(anchors.map((anchor) => anchor.group))]
    if (anchoredGroups.length > 1) {
      throwAmbiguousProject(args.caller.cwd || 'current workspace', anchoredGroups)
    }
  }
  const chosenGroup = selector
    ? selectGroupByExternalSelector(rawGroups, selector)
    : anchors[0]?.group

  if (!chosenGroup) {
    throw new ProjectEquivalenceError(
      'project_not_found',
      args.projectSelector
        ? `No project matched --project "${args.projectSelector}".`
        : 'Current directory is not inside any known Orca project. Run `orca project list --json` and pass `--project <selector>`.',
      {
        nextSteps: [
          'Run `orca project list --json` to list projects, then pass `--project <id|name>`.'
        ]
      }
    )
  }

  const anchor = anchors.find((candidate) => candidate.group === chosenGroup)
  const referenceProjectId = anchor
    ? anchor.effectiveRepo.authoritativeProjectId
    : (chosenGroup.entries.find((entry) => entry.authoritativeProjectId === selector)
        ?.authoritativeProjectId ?? chosenGroup.authoritativeProjectId)
  const matchedRepoMap = new Map<
    string,
    { entry: ScopedRepoEntry; matchSource: ProjectSessionsMatchSource }
  >()

  for (const entry of chosenGroup.entries) {
    const matchSource = determineMatchSource({
      entry,
      anchorRepoInternalId: anchor?.effectiveRepo.internalRepoId ?? null,
      referenceProjectId,
      mergeMode: args.mergeMode
    })
    matchedRepoMap.set(entry.internalRepoId, { entry, matchSource })
  }

  const matchedWorktrees: {
    entry: ScopedWorktreeEntry
    matchSource: ProjectSessionsMatchSource
  }[] = []
  for (const wtEntry of allWorktrees) {
    if (fold.mergedAwayHostIds.has(wtEntry.rawHostId)) {
      continue
    }
    const matchedRepo = wtEntry.internalRepoId ? matchedRepoMap.get(wtEntry.internalRepoId) : null
    if (matchedRepo) {
      matchedWorktrees.push({
        entry: wtEntry,
        matchSource: matchedRepo.matchSource
      })
    }
  }

  return {
    project: {
      projectSelector: chosenGroup.projectSelector,
      projectId: chosenGroup.authoritativeProjectId,
      displayName: chosenGroup.displayName,
      mergeMode: args.mergeMode
    },
    anchorRawHostId: anchor?.anchorRepo.rawHostId ?? null,
    anchorEffectiveHostId: anchor?.effectiveRepo.effectiveHostId ?? null,
    anchorWorktreeId: anchor?.anchorWorktree?.worktree.worktreeId ?? null,
    callerWorktrees: args.caller.isRemote
      ? []
      : allWorktrees.filter((entry) => entry.rawHostId === args.caller.callerExecutionHostId),
    matchedRepos: [...matchedRepoMap.values()],
    matchedWorktrees,
    fold
  }
}
