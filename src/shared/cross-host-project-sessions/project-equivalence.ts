import type { ResolveRealPath } from '../file-access/workspace-cwd-containment'
import { locateCallerAnchors, resolveEffectiveAnchorRepo } from './project-anchor-resolution'
import type { ProjectGroupingCatalog } from './project-grouping-catalog'
import { collectScopedCatalogSnapshots, type ScopedCatalogCollection } from './project-host-folding'
import {
  determineMatchSource,
  groupProjectCatalogs,
  withProjectGroupSelectors,
  type RawProjectGroup
} from './project-logical-groups'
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
  determineMatchSource,
  encodeHostCheckoutSelector,
  encodeHostProjectSelector,
  encodeProjectDefaultSelector,
  isLocalSyntheticProjectId,
  ProjectEquivalenceError,
  resolveManagedHostFolding,
  type ManagedHostFoldResolution,
  type RawProjectGroup,
  type ResolvedProjectSelection,
  type ScopedRepoEntry,
  type ScopedWorktreeEntry
}

export type CrossHostProjectCatalogInput = {
  snapshots: readonly HostCatalogSnapshot[]
  sshTargets: readonly SshTargetSnapshot[]
  pairedEnvironments: readonly PairedEnvironmentDescriptor[]
}

export type CrossHostProjectGroupingInput = CrossHostProjectCatalogInput & {
  mergeMode: ProjectSessionsMergeMode
}

export function projectCrossHostGroupingCatalogs(
  args: CrossHostProjectCatalogInput
): ProjectGroupingCatalog[] {
  return collectScopedCatalogSnapshots({ ...args, fold: resolveManagedHostFolding(args) })
    .groupingCatalogs
}

export function groupCrossHostProjectCatalogs(
  catalogs: readonly { ownerId: string; catalog: ProjectGroupingCatalog }[],
  mergeMode: ProjectSessionsMergeMode = 'default'
): ReturnType<typeof groupProjectCatalogs> {
  return groupProjectCatalogs(catalogs, mergeMode)
}

export function buildCrossHostProjectGrouping(args: CrossHostProjectGroupingInput): Pick<
  ScopedCatalogCollection,
  'allRepoEntries' | 'repoEntryByInternalId' | 'allWorktrees'
> & {
  rawGroups: RawProjectGroup[]
  fold: ManagedHostFoldResolution
} {
  const fold = resolveManagedHostFolding(args)
  const { allRepoEntries, repoEntryByInternalId, allWorktrees, groupingCatalogs } =
    collectScopedCatalogSnapshots({ ...args, fold })
  const rawGroups = groupProjectCatalogs(
    groupingCatalogs.map((catalog) => ({ ownerId: null, catalog })),
    args.mergeMode
  ).map((group) => ({
    ...group,
    entries: group.entries.map(({ internalRepoId }) => repoEntryByInternalId.get(internalRepoId)!)
  }))
  return { allRepoEntries, repoEntryByInternalId, allWorktrees, rawGroups, fold }
}

export function resolveCrossHostProjectEquivalence(
  args: CrossHostProjectGroupingInput & {
    caller: CallerIdentityContext
    projectSelector?: string | null
    resolveRealPath?: ResolveRealPath
  }
): ResolvedProjectSelection {
  const { allRepoEntries, repoEntryByInternalId, allWorktrees, rawGroups, fold } =
    buildCrossHostProjectGrouping(args)
  const groups = withProjectGroupSelectors(rawGroups)
  const selector = args.projectSelector?.trim()
  const groupsByRepo = new Map(
    groups.flatMap((group) => group.entries.map((entry) => [entry.internalRepoId, group] as const))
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
  const chosenGroup = selector ? selectGroupByExternalSelector(groups, selector) : anchors[0]?.group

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
