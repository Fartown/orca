import { projectGroupIdFromRepoId } from '../folder-workspaces/folder-workspace-worktree'
import { inheritProjectGroupsByIdentity } from '../project/groups/project-group-inheritance'
import { getFolderLaneSectionKey } from '../sidebar-list/folders/folder-workspace-occurrences'
import {
  getProjectSectionGrouping,
  type ProjectSectionProject
} from '../sidebar-list/sections/project-grouping-index'
import { buildSidebarProjectNameGroups } from '../sidebar-project-merge/sidebar-project-name-groups'
import { normalizeTypedName } from '../text/typed-name-normalization'
import type { ProjectGroupingCatalog, ProjectGroupingMember } from './project-grouping-catalog'
import {
  encodeHostCheckoutSelector,
  encodeHostProjectSelector,
  encodeInternalKey,
  encodeProjectDefaultSelector,
  type LogicalProjectGroup,
  type ScopedRepoEntry
} from './project-selectors'
import type { ProjectSessionsMatchSource, ProjectSessionsMergeMode } from './types'

export type GroupedProjectMember = ProjectGroupingMember & {
  internalRepoId: string
  ownerId: string | null
}

type ProjectBucket<Entry> = {
  entries: Entry[]
  displayName: string
  isProtectedCheckoutGroup: boolean
}

type ProjectGroup<Entry> = ProjectBucket<Entry> & {
  internalGroupKey: string
}

export type RawProjectGroup = ProjectGroup<ScopedRepoEntry>

function mergeLooseNameBuckets(
  buckets: ReadonlyMap<string, ProjectBucket<GroupedProjectMember>>
): Map<string, ProjectBucket<GroupedProjectMember>> {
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
      const name = normalizeTypedName(entry.repoDisplayName)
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

  const merged = new Map<string, ProjectBucket<GroupedProjectMember>>()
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

export function groupProjectCatalogs(
  catalogs: readonly { ownerId: string | null; catalog: ProjectGroupingCatalog }[],
  mergeMode: ProjectSessionsMergeMode
): ProjectGroup<GroupedProjectMember>[] {
  const projects = new Map<string, ProjectSectionProject>()
  const folderGroupNames = new Map<string, string>()
  const previousGroupSources: ProjectGroupingMember[] = []
  const targets = catalogs.flatMap(({ ownerId, catalog }) => {
    for (const { id, name } of catalog.folderGroupNames) {
      folderGroupNames.set(id, name)
    }

    const inherited = inheritProjectGroupsByIdentity(
      previousGroupSources,
      catalog.members,
      (member) => member.inheritanceProjectId
    )
    for (const member of inherited) {
      if (member.projectGroupId !== undefined) {
        previousGroupSources.push(member)
      }
    }

    return inherited.map((member) => {
      // Phase one already resolves globally scoped endpoint IDs. Paired catalogs each have their own local partition.
      const hostScope =
        ownerId === null ? member.rawHostId : JSON.stringify([ownerId, member.rawHostId])
      const internalRepoId = encodeInternalKey(hostScope, member.rawRepoId)
      const entry = { ...member, internalRepoId, ownerId }
      const nativeFolderGroupId = projectGroupIdFromRepoId(member.rawRepoId)
      const projectId =
        member.authoritativeProjectId ?? encodeInternalKey(hostScope, member.rawProjectId)
      if (!nativeFolderGroupId && !projects.has(projectId)) {
        projects.set(projectId, { id: projectId, displayName: member.projectDisplayName })
      }
      return { entry, nativeFolderGroupId, projectId }
    })
  })

  const baseTargets = targets.map(({ entry, nativeFolderGroupId, projectId }) => ({
    entry,
    nativeFolderGroupId,
    ...getProjectSectionGrouping(
      entry.internalRepoId,
      entry.repoDisplayName,
      nativeFolderGroupId ? undefined : projects.get(projectId),
      entry.protectedCheckout,
      undefined
    ),
    repoId: entry.internalRepoId,
    containerKey: entry.projectGroupId,
    protectedCheckout: entry.protectedCheckout
  }))
  const nameGroups =
    mergeMode === 'default'
      ? buildSidebarProjectNameGroups(baseTargets.filter((target) => !target.nativeFolderGroupId))
      : null

  const buckets = new Map<string, ProjectBucket<GroupedProjectMember>>()
  for (const target of baseTargets.sort((left, right) => left.repoId.localeCompare(right.repoId))) {
    const { entry, nativeFolderGroupId } = target
    const displayedGrouping =
      mergeMode === 'default' && nativeFolderGroupId
        ? {
            key: getFolderLaneSectionKey(nativeFolderGroupId),
            label: folderGroupNames.get(nativeFolderGroupId) ?? entry.repoDisplayName
          }
        : (nameGroups?.get(target.key) ?? target)

    const existing = buckets.get(displayedGrouping.key)
    if (existing) {
      existing.entries.push(entry)
    } else {
      buckets.set(displayedGrouping.key, {
        entries: [entry],
        displayName: displayedGrouping.label || entry.repoDisplayName,
        isProtectedCheckoutGroup: entry.protectedCheckout
      })
    }
  }

  const grouped = mergeMode === 'loose_name' ? mergeLooseNameBuckets(buckets) : buckets
  return [...grouped].map(([internalGroupKey, bucket]) => ({ internalGroupKey, ...bucket }))
}

export function withProjectGroupSelectors(
  rawGroups: readonly RawProjectGroup[]
): LogicalProjectGroup[] {
  const groupCountByAuthoritativeProjectId = new Map<string, number>()
  const groups = rawGroups.map((group) => {
    const projectIds = [
      ...new Set(group.entries.flatMap((entry) => entry.authoritativeProjectId ?? []))
    ].sort()
    for (const id of projectIds) {
      groupCountByAuthoritativeProjectId.set(
        id,
        (groupCountByAuthoritativeProjectId.get(id) ?? 0) + 1
      )
    }
    return { ...group, authoritativeProjectId: projectIds[0] ?? null }
  })

  return groups.map((group) => {
    const { authoritativeProjectId, entries, isProtectedCheckoutGroup } = group
    const first = entries[0]!
    const hostIds = [...new Set(entries.map((entry) => entry.effectiveHostId))].sort()
    let projectSelector: string
    if (isProtectedCheckoutGroup && authoritativeProjectId) {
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

    return {
      ...group,
      projectSelector,
      isLocalSyntheticGroup: authoritativeProjectId === null,
      hostIds
    }
  })
}

export function determineMatchSource(args: {
  entry: Pick<ScopedRepoEntry, 'internalRepoId' | 'authoritativeProjectId'>
  anchorRepoInternalId: string | null
  referenceProjectId: string | null
  mergeMode: ProjectSessionsMergeMode
}): ProjectSessionsMatchSource {
  if (args.anchorRepoInternalId && args.entry.internalRepoId === args.anchorRepoInternalId) {
    return 'anchor'
  }
  if (args.referenceProjectId && args.entry.authoritativeProjectId === args.referenceProjectId) {
    return 'project_id'
  }
  if (args.mergeMode === 'strict_project_id') {
    return 'project_id'
  }
  return args.mergeMode === 'loose_name' ? 'loose_name' : 'sidebar_name_group'
}
