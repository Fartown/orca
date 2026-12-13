import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { discoverNestedGitRoots } from '../runtime/workspaces/source-control/nested-git-root-discovery'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { readWorkspaceNestedReposStatus } from './workspace-nested-repos-status'

const execFileAsync = promisify(execFile)
const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd })
}

async function initRepo(dir: string, branch: string, fileName: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
  await git(dir, ['init', '-b', branch])
  await git(dir, ['config', 'user.email', 'test@orca.local'])
  await git(dir, ['config', 'user.name', 'Orca Test'])
  await fs.writeFile(path.join(dir, fileName), 'initial\n', 'utf8')
  await git(dir, ['add', '.'])
  await git(dir, ['commit', '-m', 'init'])
}

/** The host's own store: only the registered repository roots decide what may be read. */
function storeWithRepos(...repoPaths: string[]): RuntimeStore {
  const store = {
    getRepos: () => repoPaths.map((repoPath, index) => ({ id: `repo-${index}`, path: repoPath })),
    getSettings: () => ({})
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the authorization code under test reads only getRepos and getSettings from the store.
  return store as unknown as RuntimeStore
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('workspace nested repositories status', () => {
  it('lists the root repository and nested repositories with their own working-tree changes', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await fs.writeFile(path.join(root, '.gitignore'), 'api/\nservices/\n', 'utf8')
    await git(root, ['add', '.gitignore'])
    await git(root, ['commit', '-m', 'ignore nested repositories'])
    await initRepo(path.join(root, 'api'), 'feature-api', 'api.ts')
    await initRepo(path.join(root, 'services', 'web'), 'main', 'app.tsx')
    await fs.writeFile(path.join(root, 'api', 'api.ts'), 'changed\n', 'utf8')
    await fs.writeFile(path.join(root, 'services', 'web', 'new.ts'), 'new\n', 'utf8')

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root
    })

    expect(status.incomplete).toBeNull()
    expect(
      status.snapshot.repositories.map((repo) => [
        repo.relativePath,
        repo.branch,
        repo.changes.length
      ])
    ).toEqual([
      ['.', 'main', 0],
      ['api', 'feature-api', 1],
      ['services/web', 'main', 1]
    ])
    expect(status.snapshot.repositories[1]?.changes[0]?.path).toBe('api.ts')
    expect(status.snapshot.repositories[2]?.changes[0]?.untracked).toBe(true)
  })

  it('reports depth only when a repository sits below the scan depth', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(path.join(root, 'a', 'b', 'c', 'd'), 'main', 'deep.txt')
    await fs.mkdir(path.join(root, 'src', 'components', 'ui', 'icons'), { recursive: true })

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root
    })

    expect(status.incomplete).toBe('depth')
    expect(status.snapshot.repositories.map((repo) => repo.relativePath)).toEqual(['.'])
  })

  it('reports a complete scan for a deep tree without repositories', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await fs.mkdir(path.join(root, 'src', 'components', 'ui', 'icons'), { recursive: true })

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root
    })

    expect(status.incomplete).toBeNull()
    expect(status.snapshot.repositories.map((repo) => repo.relativePath)).toEqual(['.'])
  })

  it('lists an initialized submodule and omits an uninitialized one', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    const library = await makeTempDir('orca-nested-repos-lib-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(library, 'main', 'lib.ts')
    await git(root, ['-c', 'protocol.file.allow=always', 'submodule', 'add', library, 'vendor/lib'])
    await git(root, ['commit', '-m', 'add submodule'])
    await fs.mkdir(path.join(root, 'vendor', 'uninitialized'), { recursive: true })

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root
    })

    expect(status.incomplete).toBeNull()
    expect(status.snapshot.repositories.map((repo) => repo.relativePath)).toEqual([
      '.',
      'vendor/lib'
    ])
  })

  it('does not follow a symlinked directory out of the workspace root', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    const outside = await makeTempDir('orca-nested-repos-outside-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(path.join(outside, 'external'), 'main', 'external.txt')
    await fs.symlink(path.join(outside, 'external'), path.join(root, 'linked'), 'dir')

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root
    })

    expect(status.snapshot.repositories.map((repo) => repo.relativePath)).toEqual(['.'])
  })

  it('refuses a workspace root outside the authorized roots', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    const outside = await makeTempDir('orca-nested-repos-outside-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(outside, 'main', 'outside.txt')

    await expect(
      readWorkspaceNestedReposStatus(storeWithRepos(root), { workspaceRoot: outside })
    ).rejects.toThrow(/Access denied/)
  })

  it('reports the repository cap when candidates remain', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(path.join(root, 'one'), 'main', 'one.txt')
    await initRepo(path.join(root, 'two'), 'main', 'two.txt')
    const reasons: string[] = []

    const discovered = await discoverNestedGitRoots(root, {
      maxDepth: 2,
      maxRepos: 2,
      onIncomplete: (reason) => reasons.push(reason)
    })

    expect(discovered.map((entry) => entry.relativePath)).toEqual(['.', 'one'])
    expect(reasons).toEqual(['repos'])
  })

  it('reports no limit for a scan that fits', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(path.join(root, 'one'), 'main', 'one.txt')
    const reasons: string[] = []

    const discovered = await discoverNestedGitRoots(root, {
      maxDepth: 2,
      maxRepos: 2,
      onIncomplete: (reason) => reasons.push(reason)
    })

    expect(discovered.map((entry) => entry.relativePath)).toEqual(['.', 'one'])
    expect(reasons).toEqual([])
  })
})
