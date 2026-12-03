import { copyFile, mkdtemp, open, stat, realpath, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import { renameSkillPathWithWindowsRetry } from '../skills/filesystem/skill-windows-rename-retry'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { runWithGitWorktreeOperationLock } from '../../shared/git/worktrees/git-worktree-operation-lock'
import type {
  WorkbenchFile,
  WorkbenchRequest
} from '../../shared/multihost-skills/workbench-contract'

export type ReviewedSkill = {
  name: string
  files: WorkbenchFile[]
  links: { path: string; target: string | null }[]
}

type CommitRequest = Extract<WorkbenchRequest, { action: 'commit' }>

function git(cwd: string, args: string[], index?: string, stdin?: string) {
  return gitExecFileAsync(args, {
    cwd,
    hostGit: true,
    env: {
      ...process.env,
      GIT_LITERAL_PATHSPECS: '1',
      ...(index ? { GIT_INDEX_FILE: index } : {})
    },
    stdin
  }).then(({ stdout }) => stdout)
}

function isSelected(file: string, roots: readonly string[], links: ReadonlySet<string>): boolean {
  return links.has(file) || roots.some((root) => file === root || file.startsWith(`${root}/`))
}

function linksToSelectedPackage(file: string, target: string, root: string): boolean {
  return (
    !path.win32.isAbsolute(target) &&
    !path.posix.isAbsolute(target) &&
    target === path.posix.relative(path.posix.dirname(file), root)
  )
}

async function stageReviewedPackages(
  cwd: string,
  prefix: string,
  dir: string,
  index: string,
  head: string,
  packages: ReviewedSkill[]
) {
  const roots = packages.map((pkg) => `${prefix}.agents/skills/${pkg.name}`)
  const links = new Set<string>()
  const records: string[] = []
  const blob = path.join(dir, 'blob')
  const addBlob = async (file: string, bytes: Buffer, mode: string) => {
    await writeFile(blob, bytes, { mode: 0o600 })
    const oid = (await git(cwd, ['hash-object', '-w', '--no-filters', '--', blob])).trim()
    records.push(`${mode} ${oid}\t${file}`)
  }
  await git(cwd, ['read-tree', head], index)
  await git(cwd, ['rm', '--cached', '-rq', '--ignore-unmatch', '--', ...roots], index)
  for (const [i, pkg] of packages.entries()) {
    const root = roots[i]
    for (const file of pkg.files) {
      await addBlob(
        `${root}/${file.path}`,
        Buffer.from(file.content, file.encoding),
        file.executable ? '100755' : '100644'
      )
    }
    for (const link of pkg.links) {
      const file = prefix + link.path
      if (link.target !== null) {
        const target = path.sep === '\\' ? link.target.replaceAll('\\', '/') : link.target
        if (!linksToSelectedPackage(file, target, root)) {
          throw new Error('Invalid skill link target')
        }
        links.add(file)
        await addBlob(file, Buffer.from(target), '120000')
      } else {
        const entry = await git(cwd, ['ls-tree', '-z', head, '--', file])
        if (!entry.startsWith('120000 blob ') || !entry.endsWith(`\t${file}\0`)) {
          continue
        }
        const oldTarget = await git(cwd, ['cat-file', 'blob', `${head}:${file}`])
        if (!linksToSelectedPackage(file, oldTarget, root)) {
          continue
        }
        links.add(file)
        await git(cwd, ['update-index', '--force-remove', '--', file], index)
      }
    }
  }
  if (records.length) {
    await git(cwd, ['update-index', '-z', '--index-info'], index, `${records.join('\0')}\0`)
  }
  const changed = (
    await git(cwd, ['diff', '--cached', '--no-renames', '--name-only', '-z', head], index)
  )
    .split('\0')
    .filter(Boolean)
  if (!changed.length) {
    throw new Error('No selected skill changes to commit')
  }
  if (changed.some((file) => !isSelected(file, roots, links))) {
    throw new Error('Commit would change a path outside the selected skills')
  }
  return { tree: (await git(cwd, ['write-tree'], index)).trim(), paths: [...roots, ...links] }
}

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
    const originalBranch = (await git(cwd, ['symbolic-ref', '--short', 'HEAD'])).trim()
    const branch = request.newBranch?.trim() || originalBranch
    if (request.newBranch) {
      await git(cwd, ['check-ref-format', '--branch', branch])
    }
    const head = (await git(cwd, ['rev-parse', '--verify', 'HEAD'])).trim()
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
      const { tree, paths } = await stageReviewedPackages(
        cwd,
        prefix,
        dir,
        selection,
        head,
        packages
      )
      if (request.newBranch) {
        if (
          (await git(cwd, ['rev-parse', 'HEAD'])).trim() !== head ||
          (await git(cwd, ['symbolic-ref', '--short', 'HEAD'])).trim() !== originalBranch
        ) {
          throw new Error('The active Git branch changed while preparing the commit')
        }
        await git(cwd, ['switch', '-c', branch, head])
        switched = true
      }
      const handle = await open(lock, 'wx', 0o600)
      ownsLock = true
      await handle.close()
      await copyFile(index, lock)
      if (
        (await git(cwd, ['rev-parse', 'HEAD'])).trim() !== head ||
        (await git(cwd, ['symbolic-ref', '--short', 'HEAD'])).trim() !== branch
      ) {
        throw new Error('The active Git branch changed while preparing the commit')
      }
      if (await git(cwd, ['ls-files', '--unmerged', '-z'])) {
        throw new Error('Resolve Git conflicts first')
      }
      const stagedPaths = (
        await git(
          cwd,
          ['diff', '--cached', '--no-renames', '--name-only', '-z', head, '--', ...paths],
          lock
        )
      )
        .split('\0')
        .filter(Boolean)
      if (
        stagedPaths.length &&
        (await git(
          cwd,
          ['diff', '--cached', '--no-renames', '--name-only', '-z', tree, '--', ...stagedPaths],
          lock
        ))
      ) {
        throw new Error(
          'Selected skill paths contain separately staged changes; reconcile those changes before committing the reviewed package'
        )
      }
      // Prepare the real index separately; unrelated staged blobs never enter the commit index.
      await git(cwd, ['reset', '-q', tree, '--', ...paths], lock)
      // A published commit can outlive a failed index rename. Keep a complete, private recovery copy first.
      const recovery = path.join(dir, 'recovery.index')
      await copyFile(lock, recovery)
      await git(cwd, ['commit', '-m', request.message], selection)
      committed = true
      const commit = (await git(cwd, ['rev-parse', `refs/heads/${branch}`])).trim()
      try {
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
        (await git(cwd, ['rev-parse', 'HEAD'])).trim() === head &&
        (await git(cwd, ['symbolic-ref', '--short', 'HEAD'])).trim() === branch
      ) {
        await git(cwd, ['switch', originalBranch])
        await git(cwd, ['branch', '-d', '--', branch])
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
