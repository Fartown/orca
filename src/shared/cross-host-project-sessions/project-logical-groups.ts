import { projectGroupIdFromRepoId } from '../folder-workspaces/folder-workspace-worktree'
import { getFolderLaneSectionKey } from '../sidebar-list/folders/folder-workspace-occurrences'
import {
  getProjectGroupingForRepo,
  isCheckoutScopedProjectSetup,
  type buildProjectGroupingIndex,
  type ProjectSectionRepo
} from '../sidebar-list/sections/project-grouping-index'
import { toDisplayedProjectGrouping } from '../sidebar-project-merge/sidebar-project-name-groups'
import { normalizeTypedName } from '../text/typed-name-normalization'
import {
  encodeHostCheckoutSelector,
  encodeHostProjectSelector,
  encodeProjectDefaultSelector,
  type LogicalProjectGroup,
  type ScopedRepoEntry
} from './project-selectors'
import type { ProjectSessionsMergeMode } from './types'

type ProjectBucket = {
  entries: ScopedRepoEntry[]
  label: string
  isProtectedCheckoutGroup: boolean
}

function mergeLooseNameBuckets(
  buckets: ReadonlyMap<string, ProjectBucket>
): Map<string, ProjectBucket> {
  const rootByKey = new Map<string, string>()
  const anchorByName = new Map<string, string>()
  const rootOf = (key: string): string => {
    let root = key
    while (rootByKey.has(root)) {
      root = rootByKey.get(root)!
    }
    while (rootByKey.has(key)) {
      const parent = rootByKey.get(key)!
      rootByKey.set(key, root)
      key = parent
    }
    return root
  }
  for (const [key, bucket] of buckets) {
    if (bucket.isProtectedCheckoutGroup) {
      continue
    }
    for (const entry of bucket.entries) {
      const name = normalizeTypedName(entry.repo.displayName)
      if (!name) {
        continue
      }
      const anchor = anchorByName.get(name)
      if (anchor === undefined) {
        anchorByName.set(name, key)
        continue
      }
      const left = rootOf(anchor)
      const right = rootOf(key)
      if (left !== right) {
        rootByKey.set(right, left)
      }
    }
  }

  const merged = new Map<string, ProjectBucket>()
  for (const [key, bucket] of buckets) {
    const root = rootOf(key)
    const existing = merged.get(root)
    if (existing) {
      existing.entries.push(...bucket.entries)
    } else {
      merged.set(root, { ...bucket, entries: [...bucket.entries] })
    }
  }
  return merged
}

export function buildLogicalProjectGroups(args: {
  activeRepoEntries: readonly ScopedRepoEntry[]
  modelRepoMap: ReadonlyMap<string, ProjectSectionRepo>
  groupingIndex: ReturnType<typeof buildProjectGroupingIndex>
  folderGroupNames: ReadonlyMap<string, string>
  mergeMode: ProjectSessionsMergeMode
}): LogicalProjectGroup[] {
  const { activeRepoEntries, modelRepoMap, groupingIndex, folderGroupNames, mergeMode } = args
  const buckets = new Map<string, ProjectBucket>()
  for (const entry of [...activeRepoEntries].sort((left, right) =>
    left.internalRepoId.localeCompare(right.internalRepoId)
  )) {
    const setup = groupingIndex?.setupByRepoId.get(entry.internalRepoId)
    const isProtected = Boolean(
      setup && groupingIndex && isCheckoutScopedProjectSetup(setup, groupingIndex)
    )
    const folderGroupId = mergeMode === 'default' ? projectGroupIdFromRepoId(entry.rawRepoId) : null
    const baseGrouping = folderGroupId
      ? {
          key: getFolderLaneSectionKey(folderGroupId),
          label: folderGroupNames.get(folderGroupId) ?? entry.repo.displayName
        }
      : getProjectGroupingForRepo(entry.internalRepoId, modelRepoMap, groupingIndex)
    const displayedGrouping =
      mergeMode === 'default'
        ? toDisplayedProjectGrouping(baseGrouping, groupingIndex)
        : baseGrouping

    const existing = buckets.get(displayedGrouping.key)
    if (existing) {
      existing.entries.push(entry)
    } else {
      buckets.set(displayedGrouping.key, {
        entries: [entry],
        label: displayedGrouping.label || entry.repo.displayName,
        isProtectedCheckoutGroup: isProtected
      })
    }
  }

  const grouped = mergeMode === 'loose_name' ? mergeLooseNameBuckets(buckets) : buckets
  const groupCountByAuthoritativeProjectId = new Map<string, number>()
  const authoritativeIdsByGroup = new Map<string, string[]>()
  for (const [key, bucket] of grouped) {
    const projectIds = [
      ...new Set(bucket.entries.flatMap((entry) => entry.authoritativeProjectId ?? []))
    ].sort()
    authoritativeIdsByGroup.set(key, projectIds)
    for (const id of projectIds) {
      groupCountByAuthoritativeProjectId.set(
        id,
        (groupCountByAuthoritativeProjectId.get(id) ?? 0) + 1
      )
    }
  }

  const groups: LogicalProjectGroup[] = []
  for (const [internalGroupKey, bucket] of grouped) {
    const first = bucket.entries[0]!
    const hostIds = [...new Set(bucket.entries.map((e) => e.effectiveHostId))].sort()
    const authoritativeProjectId = authoritativeIdsByGroup.get(internalGroupKey)?.[0] ?? null

    let projectSelector: string
    if (bucket.isProtectedCheckoutGroup && authoritativeProjectId) {
      projectSelector = encodeHostCheckoutSelector(
        first.effectiveHostKey,
        authoritativeProjectId,
        first.rawRepoId
      )
    } else if (authoritativeProjectId) {
      const sharingCount = groupCountByAuthoritativeProjectId.get(authoritativeProjectId) ?? 1
      projectSelector =
        sharingCount > 1
          ? encodeProjectDefaultSelector(authoritativeProjectId)
          : authoritativeProjectId
    } else {
      projectSelector = encodeHostProjectSelector(first.effectiveHostKey, first.rawProjectId)
    }

    groups.push({
      internalGroupKey,
      projectSelector,
      authoritativeProjectId,
      isProtectedCheckoutGroup: bucket.isProtectedCheckoutGroup,
      isLocalSyntheticGroup: authoritativeProjectId === null,
      displayName: bucket.label,
      entries: bucket.entries,
      hostIds
    })
  }
  return groups
}
