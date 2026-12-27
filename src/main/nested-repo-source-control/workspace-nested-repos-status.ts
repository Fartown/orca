import fs from 'node:fs/promises'
import type {
  NestedRepoDiscoveryIncompleteReason,
  WorkspaceNestedReposStatus
} from '../../shared/nested-repo-source-control/types'
import type { TaskFolderMemberCheckout } from '../../shared/project/task-folder/task-folder-types'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { collectMultiRepoWorkspaceStatus } from '../runtime/workspaces/source-control/multi-repo-status-aggregator'
import { scanNestedGitRoots } from './nested-repos-discovery'
import { authorizeRepoRoot, readCanonicalAllowedRoots } from './repo-root-authorization'

/** Bounds of the panel's scan of a workspace root; anything beyond them is reported as incomplete. */
export const WORKSPACE_NESTED_REPOS_MAX_DEPTH = 3
export const WORKSPACE_NESTED_REPOS_MAX_REPOS = 50
export const WORKSPACE_NESTED_REPOS_TIMEOUT_MS = 5_000

export type WorkspaceNestedReposRequest = {
  workspaceRoot: string
  explicitMembers?: TaskFolderMemberCheckout[]
  discoverNested?: boolean
  /**
   * Read the workspace root's own status when it is a repository. The Source Control panel already
   * reads the root itself, so it leaves this off and pays for no duplicate `git status`.
   */
  includeRoot?: boolean
}

/**
 * Status of the repositories under a workspace root, read only inside this host's authorized roots.
 * `incomplete` names the limit the scan reached, so a caller never presents a bounded scan as complete.
 */
export async function readWorkspaceNestedReposStatus(
  store: RuntimeStore,
  args: WorkspaceNestedReposRequest
): Promise<WorkspaceNestedReposStatus> {
  const allowedRoots = await readCanonicalAllowedRoots(store)
  const workspaceRoot = await authorizeRepoRoot(store, args.workspaceRoot, allowedRoots)
  const candidates = new Map<string, TaskFolderMemberCheckout>()
  const addCandidate = async (candidate: TaskFolderMemberCheckout): Promise<void> => {
    const real = await fs.realpath(candidate.checkoutPath).catch(() => null)
    if (real && !candidates.has(real)) {
      candidates.set(real, candidate)
    }
  }

  for (const member of args.explicitMembers ?? []) {
    if (member.kind !== 'git') {
      continue
    }
    const authorized = await authorizeRepoRoot(store, member.checkoutPath, allowedRoots).catch(
      () => null
    )
    if (authorized) {
      await addCandidate(member)
    }
  }

  let incomplete: NestedRepoDiscoveryIncompleteReason | null = null
  if (args.discoverNested !== false) {
    const scan = await scanNestedGitRoots(workspaceRoot, {
      maxDepth: WORKSPACE_NESTED_REPOS_MAX_DEPTH,
      maxRepos: WORKSPACE_NESTED_REPOS_MAX_REPOS,
      timeoutMs: WORKSPACE_NESTED_REPOS_TIMEOUT_MS,
      authorizedRoots: allowedRoots
    })
    incomplete = scan.incomplete
    for (const root of scan.roots) {
      if (root.relativePath === '.' && !args.includeRoot) {
        continue
      }
      await addCandidate({
        // The aggregator reads a member id as "a Task Folder member"; a discovered repository has none.
        memberId: '',
        displayName: root.displayName,
        kind: 'git',
        sourcePath: root.rootPath,
        checkoutPath: root.rootPath,
        relativePath: root.relativePath
      })
    }
  }

  const snapshot = await collectMultiRepoWorkspaceStatus({
    workspaceRoot,
    explicitMembers: [...candidates.values()],
    discoverNested: false
  })
  return { snapshot, incomplete }
}
