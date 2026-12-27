import type { RepoBranchCompareResult } from '../../shared/nested-repo-source-control/types'
import {
  resolveDefaultBaseRefViaExec,
  resolveRemoteHeadBranchViaExec,
  type GitExec
} from '../../shared/git/refs/git-default-base-ref'
import { getBranchCompare } from '../git/source-control/comparisons/branch-compare'
import { runTaskFolderGit } from '../runtime/workspaces/task-folder/task-folder-git'
import { taskFolderBaseCandidates } from '../runtime/workspaces/task-folder/task-folder-remote-base'
import { assertCommitOid, assertRepoRelativeFilePath } from './repo-file-path'

const MAX_BRANCH_FILE_DIFF_BYTES = 48_000

/** Base-branch configuration a project member carries; absent for a repository that is not a member. */
export type RepoBaseRefMember = {
  displayName: string
  defaultBaseBranch?: string
  defaultRemote?: string
}

function repoGitExec(repoPath: string): GitExec {
  return async (argv) => ({ stdout: await runTaskFolderGit(repoPath, argv) })
}

async function refResolvesToCommit(repoPath: string, ref: string): Promise<boolean> {
  try {
    await runTaskFolderGit(repoPath, [
      'rev-parse',
      '--verify',
      '--quiet',
      '--end-of-options',
      `${ref}^{commit}`
    ])
    return true
  } catch {
    return false
  }
}

/**
 * The ref a repository's branch is compared against, or null when none resolves:
 * the member's configured base branch, then the default branch of the member's remote,
 * then the repository's own default base (remote HEAD, main, master).
 */
export async function resolveRepoBaseRef(
  repoPath: string,
  member?: RepoBaseRefMember
): Promise<string | null> {
  const base = member?.defaultBaseBranch?.trim()
  const remote = member?.defaultRemote?.trim()
  if (base) {
    // Local refs only: upstream's own lookup may contact the remote, which a panel refresh must not.
    for (const ref of remote ? taskFolderBaseCandidates(base, remote) : [base]) {
      if (await refResolvesToCommit(repoPath, ref)) {
        return ref
      }
    }
  }
  const exec = repoGitExec(repoPath)
  if (remote) {
    const headBranch = await resolveRemoteHeadBranchViaExec(exec, remote)
    const remoteHeadRef = headBranch ? `${remote}/${headBranch}` : null
    if (remoteHeadRef && (await refResolvesToCommit(repoPath, remoteHeadRef))) {
      return remoteHeadRef
    }
  }
  const fallback = await resolveDefaultBaseRefViaExec(exec).catch(() => null)
  return fallback && (await refResolvesToCommit(repoPath, fallback)) ? fallback : null
}

/** Branch comparison of a repository against its resolved base; `baseRef` is null when there is none. */
export async function readRepoBranchCompare(
  repoPath: string,
  member?: RepoBaseRefMember
): Promise<RepoBranchCompareResult> {
  const baseRef = await resolveRepoBaseRef(repoPath, member)
  if (!baseRef) {
    return { baseRef: null, summary: null, entries: [] }
  }
  const { summary, entries } = await getBranchCompare(repoPath, baseRef, {
    admissionTier: 'interactive'
  })
  return { baseRef, summary, entries }
}

/** Text diff of one file between the merge base and the compared head, capped for the panel. */
export async function readRepoBranchFileDiff(
  repoPath: string,
  args: { mergeBase: string; headOid: string; filePath: string }
): Promise<{ diff: string }> {
  const filePath = assertRepoRelativeFilePath(args.filePath)
  const diff = await runTaskFolderGit(repoPath, [
    'diff',
    '--no-ext-diff',
    '--no-color',
    assertCommitOid(args.mergeBase),
    assertCommitOid(args.headOid),
    '--',
    filePath
  ]).catch(() => '')
  const trimmed =
    diff.length > MAX_BRANCH_FILE_DIFF_BYTES
      ? `${diff.slice(0, MAX_BRANCH_FILE_DIFF_BYTES)}\n... (diff truncated)`
      : diff
  return { diff: trimmed }
}
