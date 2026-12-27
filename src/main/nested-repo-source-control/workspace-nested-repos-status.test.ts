import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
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

describe('workspace nested repositories status', () => {
  it('lists the nested repositories with their own working-tree changes and leaves the root out', async () => {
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
      ['api', 'feature-api', 1],
      ['services/web', 'main', 1]
    ])
    expect(status.snapshot.repositories[0]?.changes[0]?.path).toBe('api.ts')
    expect(status.snapshot.repositories[1]?.changes[0]?.untracked).toBe(true)
  })

  it('reads the root repository only when the caller asks for it', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await fs.writeFile(path.join(root, '.gitignore'), 'api/\n', 'utf8')
    await git(root, ['add', '.gitignore'])
    await git(root, ['commit', '-m', 'ignore nested repository'])
    await initRepo(path.join(root, 'api'), 'main', 'api.ts')
    await fs.writeFile(path.join(root, 'root.txt'), 'changed\n', 'utf8')

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root,
      includeRoot: true
    })

    expect(
      status.snapshot.repositories.map((repo) => [repo.relativePath, repo.changes.length])
    ).toEqual([
      ['.', 1],
      ['api', 0]
    ])
  })

  it('reports depth only when a repository sits below the scan depth', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(path.join(root, 'a', 'b', 'c', 'd'), 'main', 'deep.txt')

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root
    })

    expect(status.incomplete).toBe('depth')
    expect(status.snapshot.repositories).toEqual([])
  })

  it('reports a complete scan for a deep tree without repositories', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    await initRepo(root, 'main', 'root.txt')
    await fs.mkdir(path.join(root, 'src', 'components', 'ui', 'icons'), { recursive: true })

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root
    })

    expect(status.incomplete).toBeNull()
    expect(status.snapshot.repositories).toEqual([])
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
    expect(status.snapshot.repositories.map((repo) => repo.relativePath)).toEqual(['vendor/lib'])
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

    expect(status.snapshot.repositories).toEqual([])
  })

  it('reads explicit members inside the authorized roots and skips the others', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    const outside = await makeTempDir('orca-nested-repos-outside-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(path.join(root, 'api'), 'main', 'api.ts')
    await initRepo(outside, 'main', 'outside.txt')
    await fs.writeFile(path.join(root, 'api', 'api.ts'), 'changed\n', 'utf8')

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: root,
      discoverNested: false,
      explicitMembers: [
        {
          memberId: 'm1',
          kind: 'git',
          displayName: 'api',
          sourcePath: path.join(root, 'api'),
          checkoutPath: path.join(root, 'api'),
          relativePath: 'api'
        },
        {
          memberId: 'm2',
          kind: 'git',
          displayName: 'outside',
          sourcePath: outside,
          checkoutPath: outside,
          relativePath: 'outside'
        },
        {
          memberId: 'm3',
          kind: 'folder',
          displayName: 'notes',
          sourcePath: path.join(root, 'notes'),
          checkoutPath: path.join(root, 'notes'),
          relativePath: 'notes'
        }
      ]
    })

    expect(status.snapshot.repositories.map((repo) => [repo.memberId, repo.relativePath])).toEqual([
      ['m1', 'api']
    ])
  })

  it('refuses a workspace root that is neither inside an authorized root nor a registered worktree', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    const outside = await makeTempDir('orca-nested-repos-outside-')
    await initRepo(root, 'main', 'root.txt')
    await initRepo(outside, 'main', 'outside.txt')

    await expect(
      readWorkspaceNestedReposStatus(storeWithRepos(root), { workspaceRoot: outside })
    ).rejects.toThrow(/Access denied/)
  })

  it('reads a linked worktree of a registered repository that sits outside the authorized roots', async () => {
    const root = await makeTempDir('orca-nested-repos-')
    const parent = await makeTempDir('orca-nested-repos-parent-')
    const linked = path.join(parent, 'linked')
    await initRepo(root, 'main', 'root.txt')
    await git(root, ['worktree', 'add', '-b', 'linked', linked])
    await initRepo(path.join(linked, 'api'), 'main', 'api.ts')

    const status = await readWorkspaceNestedReposStatus(storeWithRepos(root), {
      workspaceRoot: linked
    })

    expect(status.snapshot.repositories.map((repo) => repo.relativePath)).toEqual(['api'])
  })
})
