import type {
  RepoBranchCompareResult,
  WorkspaceNestedReposStatus
} from '../../../shared/nested-repo-source-control/types'
import type { TaskFolderMemberCheckout } from '../../../shared/project/task-folder/task-folder-types'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '../runtime/rpc/calls/runtime-rpc-call'

/**
 * The host that owns the workspace runs every read; this app only forwards paths. One code path
 * serves the local runtime and a paired host's runtime.
 */
export function getWorkspaceNestedRepos(
  target: RuntimeClientTarget,
  args: {
    workspaceRoot: string
    explicitMembers?: readonly TaskFolderMemberCheckout[]
    discoverNested?: boolean
    includeRoot?: boolean
  }
): Promise<WorkspaceNestedReposStatus> {
  return callRuntimeRpc<WorkspaceNestedReposStatus>(target, 'nestedRepos.workspaceStatus', args, {
    timeoutMs: 30_000
  })
}

export function getRepoWorkingTreeFileDiff(
  target: RuntimeClientTarget,
  args: { repoRootPath: string; filePath: string; untracked: boolean }
): Promise<{ diff: string }> {
  return callRuntimeRpc<{ diff: string }>(target, 'nestedRepos.repoFileDiff', args, {
    timeoutMs: 30_000
  })
}

export function getRepoBranchCompare(
  target: RuntimeClientTarget,
  args: { repoRootPath: string; worktreeId?: string; memberId?: string }
): Promise<RepoBranchCompareResult> {
  return callRuntimeRpc<RepoBranchCompareResult>(target, 'nestedRepos.repoBranchCompare', args, {
    timeoutMs: 30_000
  })
}

export function getRepoBranchFileDiff(
  target: RuntimeClientTarget,
  args: { repoRootPath: string; mergeBase: string; headOid: string; filePath: string }
): Promise<{ diff: string }> {
  return callRuntimeRpc<{ diff: string }>(target, 'nestedRepos.repoBranchFileDiff', args, {
    timeoutMs: 30_000
  })
}
