import { copyFile, mkdtemp, open, stat, realpath, rm } from 'node:fs/promises'
import path from 'node:path'
import { workbenchCommitHooks } from './workbench-git-hooks'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import { renameSkillPathWithWindowsRetry } from '../skills/filesystem/skill-windows-rename-retry'
import {
  git,
  optionalGit,
  stageReviewedPackages,
  type ReviewedSkill
} from './workbench-git-selection'
import { runWithGitWorktreeOperationLock } from '../../shared/git/worktrees/git-worktree-operation-lock'
import type { WorkbenchRequest } from '../../shared/multihost-skills/workbench-contract'

export type { ReviewedSkill } from './workbench-git-selection'
type CommitRequest = Extract<WorkbenchRequest, { action: 'commit' }>

export async function commitWorkbenchSkills(
  workspace: string,
  request: CommitRequest,
  packages: ReviewedSkill[]
) {
  if (!packages.length || !request.message.trim()) {
    throw new Error('Select skills and enter a commit message')
  }
  const cwd = await realpath((await git(workspace, ['rev-parse', '--show-toplevel'])).trim())
  const prefix = (await git(workspace, ['rev-parse', '--show-prefix'])).trimEnd()
  return runWithGitWorktreeOperationLock(cwd, undefined, async () => {
    const readRef = async () => (await optionalGit(cwd, ['symbolic-ref', '--quiet', 'HEAD'])).trim()
    const readHead = async () =>
      (await optionalGit(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'])).trim()
    const originalRef = await readRef()
    const originalBranch = originalRef.replace(/^refs\/heads\//, '')
    const branch = request.newBranch?.trim() || originalBranch
    if (!branch) {
      throw new Error('Enter a new branch name to commit skills from detached HEAD')
    }
    const branchRef = `refs/heads/${branch}`
    if (request.newBranch) {
      await git(cwd, ['check-ref-format', '--branch', branch])
    }
    const head = await readHead()
    const base = head || (await git(cwd, ['mktree'], undefined, '')).trim()
    const gitDir = (await git(cwd, ['rev-parse', '--absolute-git-dir'])).trim()
    const dir = await mkdtemp(path.join(gitDir, 'skill-commit-'))
    const index = path.join(gitDir, 'index')
    const lock = `${index}.lock`
    let ownsLock = false
    let switched = false
    let committed = false
    let keepRecoveryIndex = false
    try {
      // A merge or rebase must finish in its own workflow, including its pre-existing index.
      for (const marker of [
        'MERGE_HEAD',
        'CHERRY_PICK_HEAD',
        'REVERT_HEAD',
        'rebase-merge',
        'rebase-apply',
        'sequencer'
      ]) {
        const present = await stat(path.join(gitDir, marker)).then(
          () => true,
          (error) => {
            if (errnoCodeOrUnknown(error) === 'ENOENT') {
              return false
            }
            throw error
          }
        )
        if (present) {
          throw new Error('Finish the in-progress Git operation first')
        }
      }
      const selection = path.join(dir, 'selection')
      const { tree, paths, roots, indexLinkRemovals } = await stageReviewedPackages(
        cwd,
        prefix,
        dir,
        selection,
        base,
        packages
      )
      if (request.newBranch) {
        if ((await readHead()) !== head || (await readRef()) !== originalRef) {
          throw new Error('The active Git branch changed while preparing the commit')
        }
        await git(cwd, ['switch', '-c', branch, ...(head ? [head] : [])])
        switched = true
      }
      const handle = await open(lock, 'wx', 0o600)
      ownsLock = true
      await handle.close()
      try {
        await copyFile(index, lock)
      } catch (error) {
        if (head || errnoCodeOrUnknown(error) !== 'ENOENT') {
          throw error
        }
        const empty = path.join(dir, 'empty-index')
        await git(cwd, ['read-tree', '--empty'], empty)
        await copyFile(empty, lock)
      }
      if ((await readHead()) !== head || (await readRef()) !== branchRef) {
        throw new Error('The active Git branch changed while preparing the commit')
      }
      if (await git(cwd, ['ls-files', '--unmerged', '-z'])) {
        throw new Error('Resolve Git conflicts first')
      }
      const stagedPaths = (
        await git(
          cwd,
          ['diff', '--cached', '--no-renames', '--name-only', '-z', base, '--', ...paths],
          lock
        )
      )
        .split('\0')
        .filter(Boolean)
      for (const [file, expected] of indexLinkRemovals) {
        if ((await git(cwd, ['ls-files', '--stage', '-z', '--', file], lock)) !== expected) {
          throw new Error('The selected staged skill link changed before commit')
        }
      }
      const independentlyStaged = stagedPaths.filter((file) => !indexLinkRemovals.has(file))
      if (
        independentlyStaged.length &&
        (await git(
          cwd,
          [
            'diff',
            '--cached',
            '--no-renames',
            '--name-only',
            '-z',
            tree,
            '--',
            ...independentlyStaged
          ],
          lock
        ))
      ) {
        throw new Error(
          'Selected skill paths contain separately staged changes; reconcile those changes before committing the reviewed package'
        )
      }
      const hooks = await workbenchCommitHooks(
        cwd,
        dir,
        (await git(cwd, ['rev-parse', '--git-path', 'hooks'])).trimEnd(),
        tree,
        branchRef,
        await git(cwd, ['-c', 'core.quotePath=true', 'ls-tree', '-r', tree, '--', ...roots])
      )
      const recovery = path.join(dir, 'recovery.index')
      await git(cwd, ['reset', '-q', tree, '--', ...paths], lock)
      await copyFile(lock, recovery)
      await git(
        cwd,
        [...hooks.args, 'commit', '-m', request.message],
        selection,
        undefined,
        hooks.env
      )
      committed = true
      const commit = (await git(cwd, ['rev-parse', '--verify', branchRef])).trim()
      try {
        // A formatter can change selected blobs after review. Publish the index for the actual commit.
        await git(cwd, ['reset', '-q', commit, '--', ...paths], lock)
        await copyFile(lock, recovery)
        await renameSkillPathWithWindowsRetry(lock, index)
        ownsLock = false
      } catch (error) {
        keepRecoveryIndex = true
        throw new Error(
          `Git created commit ${commit} on ${branch} but could not publish its index. The prepared index, including prior unrelated staged changes, is at ${recovery}. Before staging anything else, inspect that index against HEAD and restore it to ${index}. Do not repeat the commit.`,
          { cause: error }
        )
      }
      return { branch, commit }
    } finally {
      if (ownsLock) {
        await rm(lock, { force: true })
      }
      if (
        switched &&
        !committed &&
        (await readHead()) === head &&
        (await readRef()) === branchRef
      ) {
        if (head) {
          await git(cwd, originalBranch ? ['switch', originalBranch] : ['switch', '--detach', head])
          await git(cwd, ['update-ref', '-d', branchRef, head])
        } else {
          await git(cwd, ['symbolic-ref', 'HEAD', originalRef])
        }
      }
      const cleanup = keepRecoveryIndex
        ? ['selection', 'blob'].map((file) => path.join(dir, file))
        : [dir]
      for (const file of cleanup) {
        await rm(file, { recursive: true, force: true })
      }
    }
  })
}
