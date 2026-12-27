import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { TaskFolderMemberCheckout } from '../../shared/project/task-folder/task-folder-types'
import {
  RepoBranchCompareParams,
  RepoBranchFileDiffParams,
  RepoFileDiffParams,
  WorkspaceNestedReposParams
} from '../../shared/rpc-contract/nested-repo-source-control-params'
import { readWorktreeMetaForHost } from '../persistence/host-qualified-worktree-meta'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { defineMethod } from '../runtime/rpc/core'
import {
  readRepoBranchCompare,
  readRepoBranchFileDiff,
  type RepoBaseRefMember
} from './repo-branch-compare'
import { assertCommitOid, assertRepoRelativeFilePath } from './repo-file-path'
import { authorizeRepoRoot, findWorkspaceMemberCheckout } from './repo-root-authorization'
import { readRepoWorkingTreeFileDiff } from './repo-working-tree-diff'
import { readWorkspaceNestedReposStatus } from './workspace-nested-repos-status'

/** The base-branch configuration a workspace's project records for one of its members. */
function readMemberBaseRefConfig(
  store: RuntimeStore,
  worktreeId: string,
  member: TaskFolderMemberCheckout
): RepoBaseRefMember {
  const meta = readWorktreeMetaForHost(store, worktreeId, LOCAL_EXECUTION_HOST_ID)
  const project = store.getProjects?.().find((entry) => entry.id === meta?.projectId)
  const configured = project?.members?.find((entry) => entry.id === member.memberId)
  const linkedRepo = configured?.repoId
    ? store.getRepos().find((repo) => repo.id === configured.repoId)
    : undefined
  const defaultBaseBranch = configured?.defaultBaseBranch ?? linkedRepo?.worktreeBaseRef
  return {
    displayName: member.displayName,
    ...(defaultBaseBranch ? { defaultBaseBranch } : {}),
    ...(configured?.defaultRemote ? { defaultRemote: configured.defaultRemote } : {})
  }
}

export const NESTED_REPO_SOURCE_CONTROL_METHODS = [
  defineMethod({
    name: 'nestedRepos.workspaceStatus',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: WorkspaceNestedReposParams,
    handler: (params, { runtime }) => readWorkspaceNestedReposStatus(runtime.requireStore(), params)
  }),
  defineMethod({
    name: 'nestedRepos.repoFileDiff',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: RepoFileDiffParams,
    handler: async (params, { runtime }) =>
      readRepoWorkingTreeFileDiff(
        await authorizeRepoRoot(runtime.requireStore(), params.repoRootPath),
        {
          filePath: assertRepoRelativeFilePath(params.filePath),
          ...(params.untracked ? { untracked: true } : {})
        }
      )
  }),
  defineMethod({
    name: 'nestedRepos.repoBranchCompare',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: RepoBranchCompareParams,
    handler: async (params, { runtime }) => {
      const store = runtime.requireStore()
      if (params.worktreeId && params.memberId) {
        const member = findWorkspaceMemberCheckout(
          store,
          params.worktreeId,
          params.memberId,
          params.repoRootPath
        )
        if (!member) {
          throw new Error('Repository not found in this workspace')
        }
        return readRepoBranchCompare(
          member.checkoutPath,
          readMemberBaseRefConfig(store, params.worktreeId, member)
        )
      }
      return readRepoBranchCompare(await authorizeRepoRoot(store, params.repoRootPath))
    }
  }),
  defineMethod({
    name: 'nestedRepos.repoBranchFileDiff',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: RepoBranchFileDiffParams,
    handler: async (params, { runtime }) =>
      readRepoBranchFileDiff(await authorizeRepoRoot(runtime.requireStore(), params.repoRootPath), {
        mergeBase: assertCommitOid(params.mergeBase),
        headOid: assertCommitOid(params.headOid),
        filePath: assertRepoRelativeFilePath(params.filePath)
      })
  })
]
