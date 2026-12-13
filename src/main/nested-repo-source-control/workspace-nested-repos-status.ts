import type {
  NestedRepoDiscoveryIncompleteReason,
  WorkspaceNestedReposStatus
} from '../../shared/nested-repo-source-control/types'
import type { TaskFolderMemberCheckout } from '../../shared/project/task-folder/task-folder-types'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { collectAuthorizedMultiRepoStatus } from '../runtime/workspaces/source-control/task-folder-workspace-status'

/** Bounds of the panel's scan of a workspace root; anything beyond them is reported as incomplete. */
export const WORKSPACE_NESTED_REPOS_MAX_DEPTH = 3
export const WORKSPACE_NESTED_REPOS_MAX_REPOS = 50
export const WORKSPACE_NESTED_REPOS_TIMEOUT_MS = 5_000

export type WorkspaceNestedReposRequest = {
  workspaceRoot: string
  explicitMembers?: TaskFolderMemberCheckout[]
  discoverNested?: boolean
}

/**
 * Status of the repositories under a workspace root, read only inside this host's authorized roots.
 * `incomplete` names the limit the scan reached, so a caller never presents a bounded scan as complete.
 */
export async function readWorkspaceNestedReposStatus(
  store: RuntimeStore,
  args: WorkspaceNestedReposRequest
): Promise<WorkspaceNestedReposStatus> {
  let incomplete: NestedRepoDiscoveryIncompleteReason | null = null
  const snapshot = await collectAuthorizedMultiRepoStatus(store, {
    workspaceRoot: args.workspaceRoot,
    ...(args.explicitMembers ? { explicitMembers: args.explicitMembers } : {}),
    discoverNested: args.discoverNested ?? true,
    maxDepth: WORKSPACE_NESTED_REPOS_MAX_DEPTH,
    maxRepos: WORKSPACE_NESTED_REPOS_MAX_REPOS,
    timeoutMs: WORKSPACE_NESTED_REPOS_TIMEOUT_MS,
    onIncomplete: (reason) => {
      incomplete ??= reason
    }
  })
  return { snapshot, incomplete }
}
