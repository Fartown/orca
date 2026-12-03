import {
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  realpath,
  rename,
  rm,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import type {
  WorkbenchFile,
  WorkbenchRequest
} from '../../shared/multihost-skills/workbench-contract'
import { skillInstallStateKey } from '../skills/transaction-state/skill-install-provenance'
import { runSkillWorkbench } from './workbench-service'

const fixtures: string[] = []
afterEach(async () => {
  await Promise.all(fixtures.splice(0).map((path) => rm(path, { force: true, recursive: true })))
})
async function fixture() {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'orca-workbench-')))
  fixtures.push(home)
  const state = join(home, 'state')
  const root = join(home, '.agents', 'skills')
  const target = join(root, 'example')
  await mkdir(target, { recursive: true })
  await writeFile(join(target, 'SKILL.md'), 'original\r\n')
  await writeFile(join(target, 'asset.bin'), Buffer.from([0, 255, 1, 2]))
  const run = <T extends WorkbenchRequest>(r: T) =>
    runSkillWorkbench(r, { homeDirectory: home, stateDirectory: state })
  return { home, state, root, target, run }
}
const key = { scope: 'global', name: 'example' } as const
const text = (content: string): WorkbenchFile => ({
  path: 'SKILL.md',
  content,
  encoding: 'utf8',
  executable: false
})

it('publishes only one writer based on the reviewed bytes and restores a complete binary and CRLF snapshot', async () => {
  const { run } = await fixture()
  const first = await run({ ...key, action: 'read' })
  const writes = await Promise.allSettled(
    ['first', 'second'].map((body) =>
      run({ ...key, action: 'apply', expectedVersion: first.version, files: [text(body)] })
    )
  )
  expect(writes.map((w) => w.status).sort()).toEqual(['fulfilled', 'rejected'])
  const fresh = await run({ ...key, action: 'read' })
  expect(fresh.files).toHaveLength(1)
  const { snapshots } = await run({ ...key, action: 'history' })
  expect(snapshots).toHaveLength(1)
  await expect(
    run({ ...key, action: 'rollback', snapshot: snapshots[0].id, expectedVersion: first.version })
  ).rejects.toThrow('version changed')
  const restored = await run({
    ...key,
    action: 'rollback',
    snapshot: snapshots[0].id,
    expectedVersion: fresh.version
  })
  expect(restored.version).toBe(first.version)
  expect(restored.files).toEqual(
    expect.arrayContaining([
      text('original\r\n'),
      { path: 'asset.bin', encoding: 'base64', content: 'AP8BAg==', executable: false }
    ])
  )
})

it('refuses paths outside a package and rejects a symlinked package root without touching its target', async () => {
  const { run, home, target } = await fixture()
  const first = await run({ ...key, action: 'read' })
  await expect(
    run({
      ...key,
      action: 'apply',
      expectedVersion: first.version,
      files: [text('modified'), { ...text('extra'), path: '../escape' }]
    })
  ).rejects.toThrow()
  expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toBe('original\r\n')
  const external = join(home, 'external')
  await rename(target, external)
  await symlink(external, target, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(run({ ...key, action: 'read' })).rejects.toThrow('symbolic links')
  await expect(
    run({ ...key, action: 'apply', expectedVersion: first.version, files: [text('modified')] })
  ).rejects.toThrow('symbolic links')
  expect(await readFile(join(external, 'SKILL.md'), 'utf8')).toBe('original\r\n')
})

it.skipIf(process.platform === 'win32')(
  'preserves a divergent agent directory through normalization, rollback and disable/enable',
  async () => {
    const { run, home, target } = await fixture()
    const agent = join(home, '.claude', 'skills', 'example')
    await mkdir(agent, { recursive: true })
    await writeFile(join(agent, 'SKILL.md'), 'independent')
    const main = await run({ ...key, action: 'read' })
    const copy = await run({ ...key, action: 'read', source: { agent: 'claude' } })
    if (!copy.version || !main.version) {
      throw new Error('Expected fixture packages')
    }
    await run({
      ...key,
      action: 'normalize',
      agent: 'claude',
      expectedVersion: copy.version,
      canonicalVersion: main.version
    })
    expect(await readlink(agent)).toBe(relative(dirname(agent), target))
    const { snapshots } = await run({ ...key, action: 'history' })
    await run({
      ...key,
      action: 'rollback',
      snapshot: snapshots[0].id,
      expectedVersion: main.version
    })
    expect(await readFile(join(agent, 'SKILL.md'), 'utf8')).toBe('independent')
    await run({ ...key, action: 'toggle', agent: 'claude', enabled: false })
    await expect(readFile(join(agent, 'SKILL.md'))).rejects.toMatchObject({ code: 'ENOENT' })
    await run({ ...key, action: 'toggle', agent: 'claude', enabled: true })
    expect(await readFile(join(agent, 'SKILL.md'), 'utf8')).toBe('independent')
  }
)

it('recovers a displaced or fully published package after interrupted directory replacement', async () => {
  const { run, state, root, target } = await fixture()
  const stage = join(root, '.orca-skill-abcdef')
  const records = join(state, 'workbench', skillInstallStateKey(root))
  await mkdir(records, { recursive: true })
  const record = JSON.stringify({
    name: 'example',
    stage: '.orca-skill-abcdef',
    replacement: 'copy',
    completed: false
  })
  for (const published of [false, true]) {
    await mkdir(stage)
    await mkdir(join(stage, 'after'))
    await writeFile(join(stage, 'after', 'SKILL.md'), 'published')
    await writeFile(join(records, 'pending.json'), record)
    await rename(target, join(stage, 'before'))
    if (published) {
      await rename(join(stage, 'after'), target)
    }
    const result = await run({ ...key, action: 'read' })
    expect(result.files.find((f) => f.path === 'SKILL.md')?.content).toBe(
      published ? 'published' : 'original\r\n'
    )
    await expect(readFile(join(records, 'pending.json'))).rejects.toMatchObject({ code: 'ENOENT' })
  }
})

it('retains both versions when an outside writer fills a displaced target before publication', async () => {
  const { run, state, root, target } = await fixture()
  const stage = join(root, '.orca-skill-abcdef')
  const records = join(state, 'workbench', skillInstallStateKey(root))
  await mkdir(records, { recursive: true })
  await mkdir(join(stage, 'after'), { recursive: true })
  await rename(target, join(stage, 'before'))
  await mkdir(target)
  await writeFile(join(target, 'SKILL.md'), 'outside writer')
  await writeFile(
    join(records, 'pending.json'),
    JSON.stringify({
      name: 'example',
      stage: '.orca-skill-abcdef',
      replacement: 'copy',
      completed: false
    })
  )
  await expect(run({ ...key, action: 'read' })).rejects.toThrow('requires inspection')
  expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toBe('outside writer')
  expect(await readFile(join(stage, 'before', 'SKILL.md'), 'utf8')).toBe('original\r\n')
})

it.skipIf(process.platform === 'win32')(
  'attributes changed agent symlinks to their own tracked package and reads exact HEAD bytes',
  async () => {
    const { home, root, target, state } = await fixture()
    const { gitExecFileAsync } = await import('../git/command-runner/git-exec-file')
    const git = (args: string[]) => gitExecFileAsync(args, { cwd: home, hostGit: true })
    await git(['init', '-q'])
    await git(['add', '--', '.agents/skills'])
    const save = () =>
      git([
        '-c',
        'user.email=orca@example.test',
        '-c',
        'user.name=Orca',
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-qm',
        'fixture'
      ])
    await save()
    const context = { workspacePath: home, homeDirectory: home, stateDirectory: state }
    const summary = async () =>
      (await runSkillWorkbench({ scope: 'project', action: 'list' }, context)).skills.find(
        (s) => s.name === 'example'
      )
    const head = await runSkillWorkbench(
      { ...key, scope: 'project', action: 'read', source: 'head' },
      context
    )
    expect(head.files).toEqual(
      expect.arrayContaining([
        text('original\r\n'),
        { path: 'asset.bin', encoding: 'base64', content: 'AP8BAg==', executable: false }
      ])
    )
    expect((await summary())?.gitStatus).toBe('tracked')
    const agent = join(home, '.claude', 'skills')
    await mkdir(agent, { recursive: true })
    await symlink(relative(agent, target), join(agent, 'example'), 'dir')
    expect((await summary())?.gitStatus).toBe('modified')
    await git(['add', '--', '.claude/skills/example'])
    await save()
    expect((await summary())?.gitStatus).toBe('tracked')
    await git(['rm', '--', '.claude/skills/example'])
    expect((await summary())?.gitStatus).toBe('modified')
    // Another skill's untracked changes make the project dirty, without making this package modified.
    await git(['restore', '--staged', '--worktree', '--', '.claude/skills/example'])
    await mkdir(join(root, 'other'))
    await writeFile(join(root, 'other', 'SKILL.md'), 'other')
    expect(await summary()).toMatchObject({ gitStatus: 'tracked', dirtyWorktree: true })
  }
)

it.skipIf(process.platform === 'win32')(
  'refuses to normalize a provider that reads the canonical directory itself',
  async () => {
    const { home, state, target } = await fixture()
    vi.stubEnv('HOME', home)
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(home, '.agents'))
    try {
      const opts = { stateDirectory: state }
      const original = await runSkillWorkbench({ ...key, action: 'read' }, opts)
      if (!original.version) {
        throw new Error('Expected canonical skill')
      }
      const list = await runSkillWorkbench({ scope: 'global', action: 'list' }, opts)
      expect(
        list.skills.find((s) => s.name === 'example')?.placements.find((p) => p.agent === 'claude')
          ?.state
      ).toBe('shared')
      await expect(
        runSkillWorkbench(
          {
            ...key,
            action: 'normalize',
            agent: 'claude',
            expectedVersion: original.version,
            canonicalVersion: original.version
          },
          opts
        )
      ).rejects.toThrow('canonical skill directory directly')
      expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toBe('original\r\n')
    } finally {
      vi.unstubAllEnvs()
    }
  }
)
