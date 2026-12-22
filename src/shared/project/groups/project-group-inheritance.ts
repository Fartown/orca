import {
  getProjectIdentityKey,
  isRepoKeyedProjectId
} from '../host-setup/project-host-setup-projection'
import type { Repo } from '../../repository/repo-types'

/** Fetched repos that name no group take the group another host's copy of the same project has. */
export function applyInheritedProjectGroups(
  previous: readonly Repo[],
  fetched: readonly Repo[]
): Repo[] {
  return inheritProjectGroupsByIdentity(
    previous,
    fetched,
    getProjectIdentityKey,
    (repo, projectId) =>
      isRepoKeyedProjectId(projectId) && repo.kind !== 'folder' && !repo.linkedFolderProjectId
  )
}

export function inheritProjectGroupsByIdentity<T extends Pick<Repo, 'projectGroupId'>>(
  previous: readonly T[],
  fetched: readonly T[],
  getIdentityKey: (item: T) => string | null,
  // A repo-keyed identity names one host's copy, so its group is not shared.
  isHostLocalIdentity: (item: T, projectId: string) => boolean = (_item, projectId) =>
    isRepoKeyedProjectId(projectId)
): T[] {
  const projectGroupIdByProject = new Map<string, string | null>()
  for (const repo of previous) {
    const projectGroupId =
      repo.projectGroupId === undefined ? undefined : (repo.projectGroupId ?? null)
    if (projectGroupId === undefined) {
      continue
    }
    const projectId = getIdentityKey(repo)
    if (!projectId || isHostLocalIdentity(repo, projectId)) {
      continue
    }
    if (!projectGroupIdByProject.has(projectId)) {
      projectGroupIdByProject.set(projectId, projectGroupId)
    }
  }
  if (projectGroupIdByProject.size === 0) {
    return [...fetched]
  }
  return fetched.map((repo) => {
    if (repo.projectGroupId !== undefined) {
      return repo
    }
    const projectId = getIdentityKey(repo)
    const inheritedProjectGroupId = projectId ? projectGroupIdByProject.get(projectId) : undefined
    if (inheritedProjectGroupId === undefined) {
      return repo
    }
    // Why: project groups are a local affordance; runtime copies of the same canonical project should appear in the user's existing group.
    return { ...repo, projectGroupId: inheritedProjectGroupId }
  })
}
