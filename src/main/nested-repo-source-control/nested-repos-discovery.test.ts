import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { scanNestedGitRoots } from './nested-repos-discovery'

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

/** A directory Git would recognize as a repository, without running Git. */
async function makeRepo(dir: string): Promise<string> {
  await fs.mkdir(path.join(dir, '.git'), { recursive: true })
  await fs.writeFile(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8')
  return dir
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true })
  }
})

describe('nested repository scan', () => {
  it('returns the root and the repositories nested inside it, breadth first', async () => {
    const root = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await makeRepo(path.join(root, 'api'))
    await makeRepo(path.join(root, 'services', 'web'))
    await fs.mkdir(path.join(root, 'src', 'components'), { recursive: true })

    const result = await scanNestedGitRoots(root)

    expect(result.incomplete).toBeNull()
    expect(result.roots.map((entry) => entry.relativePath)).toEqual(['.', 'api', 'services/web'])
    expect(result.roots.map((entry) => entry.displayName)).toEqual([
      path.basename(root),
      'api',
      'web'
    ])
    expect(result.roots.map((entry) => entry.isWorktreeOrSubmodule)).toEqual([false, false, false])
  })

  it('recognizes a .git pointer file whose target is inside the workspace', async () => {
    const root = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await fs.mkdir(path.join(root, '.git', 'modules', 'vendor', 'lib'), { recursive: true })
    await fs.mkdir(path.join(root, 'vendor', 'lib'), { recursive: true })
    await fs.writeFile(
      path.join(root, 'vendor', 'lib', '.git'),
      'gitdir: ../../.git/modules/vendor/lib\n',
      'utf8'
    )

    const result = await scanNestedGitRoots(root)

    expect(result.roots.map((entry) => entry.relativePath)).toEqual(['.', 'vendor/lib'])
    expect(result.roots[1]?.isWorktreeOrSubmodule).toBe(true)
  })

  it('reports depth when a repository sits within two levels below the scan depth', async () => {
    const root = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await makeRepo(path.join(root, 'a', 'b'))

    const result = await scanNestedGitRoots(root, { maxDepth: 1 })

    expect(result.roots.map((entry) => entry.relativePath)).toEqual(['.'])
    expect(result.incomplete).toBe('depth')
  })

  it('reports a complete scan when no repository is seen below the scan depth', async () => {
    const root = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await makeRepo(path.join(root, 'a', 'b', 'c', 'd'))
    await fs.mkdir(path.join(root, 'src', 'components', 'ui', 'icons'), { recursive: true })

    const result = await scanNestedGitRoots(root, { maxDepth: 1 })

    expect(result.roots.map((entry) => entry.relativePath)).toEqual(['.'])
    expect(result.incomplete).toBeNull()
  })

  it('reports the repository cap only when candidates remain', async () => {
    const capped = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await makeRepo(path.join(capped, 'one'))
    await makeRepo(path.join(capped, 'two'))

    const cappedResult = await scanNestedGitRoots(capped, { maxDepth: 2, maxRepos: 2 })

    expect(cappedResult.roots.map((entry) => entry.relativePath)).toEqual(['.', 'one'])
    expect(cappedResult.incomplete).toBe('repos')

    const exact = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await makeRepo(path.join(exact, 'one'))

    const exactResult = await scanNestedGitRoots(exact, { maxDepth: 2, maxRepos: 2 })

    expect(exactResult.roots.map((entry) => entry.relativePath)).toEqual(['.', 'one'])
    expect(exactResult.incomplete).toBeNull()
  })

  it('reports time only when a repository was still queued at the deadline', async () => {
    const withQueuedRepo = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await makeRepo(path.join(withQueuedRepo, 'one'))
    await makeRepo(path.join(withQueuedRepo, 'two'))
    let calls = 0
    const now = (): number => (calls++ < 2 ? 0 : 10_000)

    const expiredResult = await scanNestedGitRoots(withQueuedRepo, { timeoutMs: 100, now })

    expect(expiredResult.roots.map((entry) => entry.relativePath)).toEqual(['.'])
    expect(expiredResult.incomplete).toBe('time')

    const withoutQueuedRepo = await makeRepo(await makeTempDir('orca-nested-scan-'))
    await fs.mkdir(path.join(withoutQueuedRepo, 'src', 'components'), { recursive: true })
    calls = 0

    const cleanResult = await scanNestedGitRoots(withoutQueuedRepo, { timeoutMs: 100, now })

    expect(cleanResult.roots.map((entry) => entry.relativePath)).toEqual(['.'])
    expect(cleanResult.incomplete).toBeNull()
  })

  it('never follows a symlinked directory and never skips into dependency folders', async () => {
    const root = await makeRepo(await makeTempDir('orca-nested-scan-'))
    const outside = await makeTempDir('orca-nested-scan-outside-')
    await makeRepo(path.join(outside, 'external'))
    await fs.symlink(path.join(outside, 'external'), path.join(root, 'linked'), 'dir')
    await makeRepo(path.join(root, 'node_modules', 'pkg'))
    await makeRepo(path.join(root, 'real'))

    const result = await scanNestedGitRoots(root)

    expect(result.roots.map((entry) => entry.relativePath)).toEqual(['.', 'real'])
  })
})
