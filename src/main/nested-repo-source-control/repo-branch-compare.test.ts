import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import type { TaskFolderMemberCheckout } from '../../shared/project/task-folder/task-folder-types'
import {
  readRepoBranchCompare,
  readRepoBranchFileDiff,
  resolveRepoBaseRef
} from './repo-branch-compare'
import { assertCommitOid, assertRepoRelativeFilePath } from './repo-file-path'
import { authorizeRepoRoot, findWorkspaceMemberCheckout } from './repo-root-authorization'
import { readRepoWorkingTreeFileDiff } from './repo-working-tree-diff'

const execFileAsync = promisify(execFile)
const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd })
  return stdout.trim()
}

async function commitFile(
  cwd: string,
  fileName: string,
  content: string,
  message: string
): Promise<void> {
  await fs.writeFile(path.join(cwd, fileName), content, 'utf8')
  await git(cwd, ['add', fileName])
  await git(cwd, ['commit', '-m', message])
}

/** An origin with `main` and `develop`, plus a clone on a feature branch one commit ahead of `main`. */
async function makeCloneWithFeature(): Promise<{ origin: string; clone: string }> {
  const origin = await makeTempDir('orca-branch-compare-origin-')
  await git(origin, ['init', '-b', 'main'])
  await git(origin, ['config', 'user.email', 'test@orca.local'])
  await git(origin, ['config', 'user.name', 'Orca Test'])
  await commitFile(origin, 'base.txt', 'base\n', 'base')
  await git(origin, ['branch', 'develop'])
  const clone = await makeTempDir('orca-branch-compare-clone-')
  await git(clone, ['clone', origin, '.'])
  await git(clone, ['config', 'user.email', 'test@orca.local'])
  await git(clone, ['config', 'user.name', 'Orca Test'])
  await git(clone, ['checkout', '-b', 'feature'])
  await commitFile(clone, 'feature.txt', 'feature\n', 'feature work')
  return { origin, clone }
}

function storeWithRepos(...repoPaths: string[]): RuntimeStore {
  const store = {
    getRepos: () => repoPaths.map((repoPath, index) => ({ id: `repo-${index}`, path: repoPath })),
    getProjects: () => [],
    getProjectGroups: () => [],
    getFolderWorkspaces: () => [],
    getSettings: () => ({})
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the authorization code under test reads only these members of the store.
  return store as unknown as RuntimeStore
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('repository branch comparison', () => {
  it('compares against the remote default branch and lists the branch changes', async () => {
    const { clone } = await makeCloneWithFeature()

    const result = await readRepoBranchCompare(clone)

    expect(result.baseRef).toBe('origin/main')
    expect(result.summary?.status).toBe('ready')
    expect(result.summary?.compareRef).toBe('feature')
    expect(result.summary?.commitsAhead).toBe(1)
    expect(result.summary?.commitsBehind).toBe(0)
    expect(result.entries).toEqual([{ path: 'feature.txt', status: 'added', added: 1, removed: 0 }])
  })

  it("prefers a member's configured base branch on its remote", async () => {
    const { clone } = await makeCloneWithFeature()
    await commitFile(clone, 'develop-only.txt', 'develop\n', 'develop work')

    const baseRef = await resolveRepoBaseRef(clone, {
      displayName: 'api',
      defaultBaseBranch: 'develop',
      defaultRemote: 'origin'
    })

    expect(baseRef).toBe('origin/develop')
  })

  it("uses the default branch of a member's own remote", async () => {
    const { origin, clone } = await makeCloneWithFeature()
    await git(clone, ['remote', 'add', 'upstream', origin])
    await git(clone, ['fetch', 'upstream'])
    await git(clone, ['remote', 'set-head', 'upstream', '--auto'])

    const baseRef = await resolveRepoBaseRef(clone, {
      displayName: 'api',
      defaultRemote: 'upstream'
    })

    expect(baseRef).toBe('upstream/main')
  })

  it('falls back to the local main branch without a remote', async () => {
    const repo = await makeTempDir('orca-branch-compare-local-')
    await git(repo, ['init', '-b', 'main'])
    await git(repo, ['config', 'user.email', 'test@orca.local'])
    await git(repo, ['config', 'user.name', 'Orca Test'])
    await commitFile(repo, 'base.txt', 'base\n', 'base')
    await git(repo, ['checkout', '-b', 'feature'])
    await commitFile(repo, 'feature.txt', 'feature\n', 'feature work')

    const result = await readRepoBranchCompare(repo)

    expect(result.baseRef).toBe('main')
    expect(result.summary?.status).toBe('ready')
    expect(result.entries.map((entry) => entry.path)).toEqual(['feature.txt'])
  })

  it('reports no base for a repository without any branch', async () => {
    const repo = await makeTempDir('orca-branch-compare-empty-')
    await git(repo, ['init', '-b', 'main'])

    const result = await readRepoBranchCompare(repo)

    expect(result).toEqual({ baseRef: null, summary: null, entries: [] })
  })

  it('returns the text diff of one branch-changed file', async () => {
    const { clone } = await makeCloneWithFeature()
    const compare = await readRepoBranchCompare(clone)

    const { diff } = await readRepoBranchFileDiff(clone, {
      mergeBase: compare.summary?.mergeBase ?? '',
      headOid: compare.summary?.headOid ?? '',
      filePath: 'feature.txt'
    })

    expect(diff).toContain('+++ b/feature.txt')
    expect(diff).toContain('+feature')
  })

  it('rejects file paths and revisions that leave the repository', async () => {
    for (const filePath of ['../outside.txt', '/etc/passwd', '.git/config', 'a/../../b', 'C:/x']) {
      expect(() => assertRepoRelativeFilePath(filePath)).toThrow('Invalid file path')
    }
    expect(assertRepoRelativeFilePath('-n')).toBe('-n')
    expect(assertRepoRelativeFilePath('src\\main\\index.ts')).toBe('src/main/index.ts')
    expect(() => assertCommitOid('--stat')).toThrow('Invalid commit oid')
    expect(() => assertCommitOid('HEAD')).toThrow('Invalid commit oid')
    expect(assertCommitOid('a'.repeat(40))).toBe('a'.repeat(40))

    const repo = await makeTempDir('orca-branch-compare-guard-')
    await git(repo, ['init', '-b', 'main'])
    await expect(
      readRepoBranchFileDiff(repo, {
        mergeBase: 'a'.repeat(40),
        headOid: 'b'.repeat(40),
        filePath: '../outside.txt'
      })
    ).rejects.toThrow('Invalid file path')
    await expect(
      readRepoBranchFileDiff(repo, {
        mergeBase: '--stat',
        headOid: 'b'.repeat(40),
        filePath: 'inside.txt'
      })
    ).rejects.toThrow('Invalid commit oid')
  })

  it('reads a file whose name looks like a Git option as a path', async () => {
    const repo = await makeTempDir('orca-branch-compare-dash-')
    await git(repo, ['init', '-b', 'main'])
    await git(repo, ['config', 'user.email', 'test@orca.local'])
    await git(repo, ['config', 'user.name', 'Orca Test'])
    await commitFile(repo, 'base.txt', 'base\n', 'base')
    const base = await git(repo, ['rev-parse', 'HEAD'])
    await fs.writeFile(path.join(repo, '-n'), 'option-like\n', 'utf8')
    await git(repo, ['add', '--', '-n'])
    await git(repo, ['commit', '-m', 'add a file named like an option'])
    const head = await git(repo, ['rev-parse', 'HEAD'])

    const { diff } = await readRepoBranchFileDiff(repo, {
      mergeBase: base,
      headOid: head,
      filePath: '-n'
    })

    expect(diff).toContain('+++ b/-n')
    expect(diff).toContain('+option-like')
  })
})

describe('repository root authorization', () => {
  it('resolves a registered repository root and refuses one outside', async () => {
    const repo = await makeTempDir('orca-repo-auth-')
    const outside = await makeTempDir('orca-repo-auth-outside-')
    await git(repo, ['init', '-b', 'main'])
    await git(outside, ['init', '-b', 'main'])

    expect(await authorizeRepoRoot(storeWithRepos(repo), repo)).toBe(await fs.realpath(repo))
    await expect(authorizeRepoRoot(storeWithRepos(repo), outside)).rejects.toThrow(/Access denied/)
  })

  it('resolves a linked worktree of a registered repository outside the authorized roots', async () => {
    const repo = await makeTempDir('orca-repo-auth-')
    const parent = await makeTempDir('orca-repo-auth-parent-')
    const linked = path.join(parent, 'linked')
    await git(repo, ['init', '-b', 'main'])
    await git(repo, ['config', 'user.email', 'test@orca.local'])
    await git(repo, ['config', 'user.name', 'Orca Test'])
    await commitFile(repo, 'base.txt', 'base\n', 'base')
    await git(repo, ['worktree', 'add', '-b', 'linked', linked])

    expect(await authorizeRepoRoot(storeWithRepos(repo), linked)).toBe(await fs.realpath(linked))
    await expect(
      authorizeRepoRoot(storeWithRepos(repo), path.join(parent, 'elsewhere'))
    ).rejects.toThrow(/Access denied/)
  })

  it('finds a member checkout only by the path the workspace recorded', () => {
    const rows: Record<string, { taskFolderMembers: TaskFolderMemberCheckout[] }> = {
      'repo-1::/ws': {
        taskFolderMembers: [
          {
            memberId: 'm1',
            kind: 'git',
            checkoutPath: '/ws/api',
            displayName: 'api',
            sourcePath: '/src/api',
            relativePath: 'api'
          }
        ]
      }
    }
    const store = {
      getWorktreeMetaForHost: (worktreeId: string, hostId: string) =>
        hostId === 'local' ? rows[worktreeId] : undefined
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the lookup under test reads only getWorktreeMetaForHost from the store.
    const typedStore = store as unknown as RuntimeStore

    expect(
      findWorkspaceMemberCheckout(typedStore, 'repo-1::/ws', 'm1', '/ws/api')?.displayName
    ).toBe('api')
    expect(
      findWorkspaceMemberCheckout(typedStore, 'repo-1::/ws', 'm1', '/ws/other')
    ).toBeUndefined()
    expect(findWorkspaceMemberCheckout(typedStore, 'repo-1::/ws', 'm2', '/ws/api')).toBeUndefined()
    expect(
      findWorkspaceMemberCheckout(typedStore, 'repo-1::missing', 'm1', '/ws/api')
    ).toBeUndefined()
  })
})

describe('repository working-tree diff', () => {
  it('returns staged, unstaged and untracked content for one file', async () => {
    const repo = await makeTempDir('orca-working-tree-diff-')
    await git(repo, ['init', '-b', 'main'])
    await git(repo, ['config', 'user.email', 'test@orca.local'])
    await git(repo, ['config', 'user.name', 'Orca Test'])
    await commitFile(repo, 'tracked.txt', 'one\n', 'init')
    await fs.writeFile(path.join(repo, 'tracked.txt'), 'two\n', 'utf8')
    await git(repo, ['add', 'tracked.txt'])
    await fs.writeFile(path.join(repo, 'tracked.txt'), 'three\n', 'utf8')
    await fs.writeFile(path.join(repo, 'untracked.txt'), 'new\n', 'utf8')

    const { diff } = await readRepoWorkingTreeFileDiff(repo, {
      filePath: 'tracked.txt'
    })
    const untracked = await readRepoWorkingTreeFileDiff(repo, {
      filePath: 'untracked.txt',
      untracked: true
    })

    expect(diff).toContain('=== Staged (will be committed) ===')
    expect(diff).toContain('=== Unstaged (not in commit) ===')
    expect(diff).toContain('+two')
    expect(diff).toContain('+three')
    expect(untracked.diff).toBe('--- /dev/null\n+++ b/untracked.txt\n+new\n+')
  })

  it('refuses an untracked path that links outside the repository', async () => {
    const repo = await makeTempDir('orca-working-tree-diff-')
    const outside = await makeTempDir('orca-working-tree-diff-outside-')
    await git(repo, ['init', '-b', 'main'])
    await fs.writeFile(path.join(outside, 'secret.txt'), 'secret\n', 'utf8')
    await fs.symlink(path.join(outside, 'secret.txt'), path.join(repo, 'link.txt'))

    await expect(
      readRepoWorkingTreeFileDiff(repo, { filePath: 'link.txt', untracked: true })
    ).rejects.toThrow('File path outside repository root')
  })
})
