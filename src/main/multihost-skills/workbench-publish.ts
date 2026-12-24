import { realpath } from 'node:fs/promises'
import { resolveConfiguredGitPushTarget } from '../../shared/git/remotes/git-push-target-resolution'
import { normalizeGitErrorMessage } from '../../shared/git/remotes/git-remote-error'
import { runWithGitWorktreeOperationLock } from '../../shared/git/worktrees/git-worktree-operation-lock'
import { readOperationInProgress } from '../git/source-control/mutations/git-conflict-operation'
import type { WorkbenchRequest } from '../../shared/multihost-skills/workbench-contract'
import { git } from './workbench-git-selection'

export async function publishWorkbenchCommit(
  workspace: string,
  { branch, commit }: Extract<WorkbenchRequest, { action: 'publish' }>
) {
  const cwd = await realpath((await git(workspace, ['rev-parse', '--show-toplevel'])).trimEnd())
  return runWithGitWorktreeOperationLock(cwd, undefined, async () => {
    const ref = `refs/heads/${branch}`
    const verify = async () => {
      if (
        (await git(cwd, ['symbolic-ref', '--quiet', 'HEAD'])).trimEnd() !== ref ||
        (await git(cwd, ['rev-parse', '--verify', 'HEAD'])).trimEnd() !== commit
      ) {
        throw new Error('The branch or reviewed commit changed. Check the project again.')
      }
    }
    await verify()
    if (await readOperationInProgress(cwd)) {
      throw new Error('Finish the current Git operation before pushing.')
    }
    const destination = await resolveConfiguredGitPushTarget(async (args) => ({
      stdout: await git(cwd, args)
    }))
    if (destination.kind === 'rejected') {
      throw new Error(destination.message)
    }
    if (
      destination.kind === 'target' &&
      destination.refspec !== 'HEAD' &&
      destination.refspec !== `HEAD:${branch}`
    ) {
      throw new Error('The configured push branch does not match the reviewed branch.')
    }
    const remote = destination.remote ?? 'origin'
    await verify()
    // An external checkout can still move HEAD after the check. Pin both ends of the refspec.
    try {
      await git(cwd, ['push', '--no-follow-tags', '--', remote, `${commit}:${ref}`])
    } catch (error) {
      throw new Error(normalizeGitErrorMessage(error, 'push'))
    }
    // Pushing an object ID cannot set upstream tracking with --set-upstream.
    try {
      await git(cwd, ['branch', `--set-upstream-to=refs/remotes/${remote}/${branch}`, '--', branch])
    } catch {
      throw new Error(
        'The reviewed commit was pushed, but Git could not set the local tracking branch.'
      )
    }
    return { branch, commit }
  })
}
