import {
  chmod,
  stat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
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

it.skipIf(process.platform === 'win32')(
  'preserves host permissions and empty directories across edits and restores their archived values privately',
  async () => {
    const { run, target, state, root } = await fixture()
    const manifest = join(target, 'SKILL.md')
    const empty = join(target, 'assets', 'placeholders')
    const mode = async (path: string) => (await stat(path)).mode & 0o777
    await mkdir(empty, { recursive: true })
    await chmod(target, 0o750)
    await chmod(manifest, 0o640)
    await chmod(join(target, 'assets'), 0o550)
    await chmod(empty, 0o555)
    const original = await run({ ...key, action: 'read' })
    const added = { ...text('new'), path: 'scripts/new' }
    const edited = await run({
      ...key,
      action: 'apply',
      expectedVersion: original.version,
      files: [text('edited'), added]
    })
    expect(
      await Promise.all([target, manifest, empty, join(target, added.path)].map(mode))
    ).toEqual([0o750, 0o640, 0o555, 0o600])
    const {
      snapshots: [snapshot]
    } = await run({ ...key, action: 'history' })
    const archive = join(
      state,
      'workbench',
      skillInstallStateKey(root),
      'history',
      skillInstallStateKey(target),
      snapshot.id
    )
    expect(
      await Promise.all(
        [archive, join(archive, 'layout.json'), join(archive, 'package', 'SKILL.md')].map(mode)
      )
    ).toEqual([0o700, 0o600, 0o600])
    await chmod(manifest, 0o600)
    await chmod(join(target, 'assets'), 0o700)
    await rm(empty, { recursive: true })
    await run({
      ...key,
      action: 'rollback',
      expectedVersion: edited.version,
      snapshot: snapshot.id
    })
    expect(await Promise.all([target, manifest, join(target, 'assets'), empty].map(mode))).toEqual([
      0o750, 0o640, 0o550, 0o555
    ])
    await expect(stat(join(target, 'scripts'))).rejects.toMatchObject({ code: 'ENOENT' })
    // A second rollback of identical file bytes still restores a permission-only change.
    await chmod(manifest, 0o644)
    await run({
      ...key,
      action: 'rollback',
      expectedVersion: original.version,
      snapshot: snapshot.id
    })
    expect(await mode(manifest)).toBe(0o640)
    await chmod(join(target, 'assets'), 0o700)
  }
)

it('publishes reviewed path casing and remaps empty directories and modes through case-only renames', async () => {
  const { run, target } = await fixture()
  await mkdir(join(target, 'Docs', 'Empty'), { recursive: true })
  await mkdir(join(target, 'Replace', 'Leftover'), { recursive: true })
  await writeFile(join(target, 'Docs', 'A.md'), 'old')
  await writeFile(join(target, 'Expand'), 'old file')
  if (process.platform !== 'win32') {
    await chmod(join(target, 'Docs'), 0o750)
    await chmod(join(target, 'Docs', 'Empty'), 0o710)
    await chmod(join(target, 'Docs', 'A.md'), 0o640)
  }
  const original = await run({ ...key, action: 'read' })
  const published = await run({
    ...key,
    action: 'apply',
    expectedVersion: original.version,
    files: [
      text('edited'),
      { ...text('new'), path: 'docs/a.md' },
      { ...text('now a file'), path: 'replace' },
      { ...text('now a directory'), path: 'expand/new' }
    ]
  })
  expect((await readdir(target)).sort()).toEqual(['SKILL.md', 'docs', 'expand', 'replace'])
  expect((await readdir(join(target, 'docs'))).sort()).toEqual(['Empty', 'a.md'])
  expect(await readdir(join(target, 'docs', 'Empty'))).toEqual([])
  expect(await readFile(join(target, 'replace'), 'utf8')).toBe('now a file')
  expect(await readFile(join(target, 'expand', 'new'), 'utf8')).toBe('now a directory')
  if (process.platform !== 'win32') {
    const modes = await Promise.all(
      ['docs', 'docs/Empty', 'docs/a.md'].map(
        async (path) => (await stat(join(target, path))).mode & 0o777
      )
    )
    expect(modes).toEqual([0o750, 0o710, 0o640])
  }
  const {
    snapshots: [snapshot]
  } = await run({ ...key, action: 'history' })
  await run({
    ...key,
    action: 'rollback',
    expectedVersion: published.version,
    snapshot: snapshot.id
  })
  expect((await readdir(target)).sort()).toEqual([
    'Docs',
    'Expand',
    'Replace',
    'SKILL.md',
    'asset.bin'
  ])
  expect((await readdir(join(target, 'Docs'))).sort()).toEqual(['A.md', 'Empty'])
  expect(await readdir(join(target, 'Replace'))).toEqual(['Leftover'])
})

it('restores an existing snapshot whose record predates host layout metadata', async () => {
  const { run, state, root, target } = await fixture()
  const original = await run({ ...key, action: 'read' })
  const changed = await run({
    ...key,
    action: 'apply',
    expectedVersion: original.version,
    files: [text('changed')]
  })
  const {
    snapshots: [snapshot]
  } = await run({ ...key, action: 'history' })
  const archive = join(
    state,
    'workbench',
    skillInstallStateKey(root),
    'history',
    skillInstallStateKey(target),
    snapshot.id
  )
  const record = join(archive, 'record.json')
  const legacy = JSON.parse(await readFile(record, 'utf8'))
  delete legacy.layoutDigest
  await writeFile(record, JSON.stringify(legacy))
  await rm(join(archive, 'layout.json'))
  await mkdir(join(target, 'existing-empty'))
  const restored = await run({
    ...key,
    action: 'rollback',
    expectedVersion: changed.version,
    snapshot: snapshot.id
  })
  expect(restored.version).toBe(original.version)
  expect((await stat(join(target, 'existing-empty'))).isDirectory()).toBe(true)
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
  const alias = join(home, '.claude', 'skills', 'example')
  await mkdir(dirname(alias), { recursive: true })
  await symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir')
  await mkdir(join(home, '.agents', 'skills', 'safe'))
  await writeFile(join(home, '.agents', 'skills', 'safe', 'SKILL.md'), 'safe')
  const inventory = await run({ scope: 'global', action: 'list' })
  expect(inventory.skills.map((s) => [s.name, s.problem])).toEqual([
    ['example', 'link'],
    ['safe', undefined]
  ])
  expect(inventory.skills[0].placements.find((p) => p.agent === 'claude')?.state).toBe('external')
  await expect(run({ ...key, action: 'read' })).rejects.toThrow('symbolic links')
  await expect(
    run({ ...key, action: 'apply', expectedVersion: first.version, files: [text('modified')] })
  ).rejects.toThrow('symbolic links')
  expect(await readFile(join(external, 'SKILL.md'), 'utf8')).toBe('original\r\n')
})

it('keeps a disabled package intact when a new package occupies its path', async () => {
  const { run, home, target } = await fixture()
  const { version } = await run({ ...key, action: 'read' })
  const toggle = (enabled: boolean) =>
    run({ ...key, action: 'setShared', enabled, expectedVersion: version! })
  await toggle(false)
  await expect(
    run({ ...key, action: 'apply', expectedVersion: null, files: [text('collision')] })
  ).rejects.toThrow('disabled')
  await mkdir(target)
  await writeFile(join(target, 'SKILL.md'), 'new package')
  await expect(toggle(true)).rejects.toThrow('occupies')
  const inventory = await run({ scope: 'global', action: 'list' })
  expect(inventory.skills[0].parkedConflict).toBe(
    join(home, '.agents', '.orca-disabled-skills', 'skills', 'example')
  )
  expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toBe('new package')
  await rename(target, join(home, 'moved'))
  await toggle(true)
  expect(await readFile(join(target, 'SKILL.md'), 'utf8')).toBe('original\r\n')
  const restored = await readFile(join(target, 'asset.bin'))
  expect(restored.length).toBe(4)
  expect(restored.equals(Buffer.from([0, 255, 1, 2]))).toBe(true)
})

it('preserves a divergent agent directory through normalization, rollback and disable/enable', async () => {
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
  expect(await realpath(agent)).toBe(target)
  if (process.platform !== 'win32') {
    expect(await readlink(agent)).toBe(relative(dirname(agent), target))
  }
  const placement = (await run({ scope: 'global', action: 'list' })).skills[0].placements.find(
    (row) => row.agent === 'claude'
  )
  expect(placement?.state).toBe('linked')
  expect(Boolean(placement?.nonGitLink)).toBe(process.platform === 'win32')
  const { snapshots } = await run({ ...key, action: 'history' })
  await run({
    ...key,
    action: 'rollback',
    snapshot: snapshots[0].id,
    expectedVersion: main.version
  })
  expect(await readFile(join(agent, 'SKILL.md'), 'utf8')).toBe('independent')
  const linked = (await run({ ...key, action: 'history' })).snapshots.find(
    (s) => s.operation === 'rollback'
  )!
  await run({
    ...key,
    action: 'apply',
    expectedVersion: main.version,
    files: [text('new canonical')]
  })
  await expect(
    run({ ...key, action: 'rollback', snapshot: linked.id, expectedVersion: copy.version })
  ).rejects.toThrow('version changed')
  expect(await readFile(join(agent, 'SKILL.md'), 'utf8')).toBe('independent')
  await expect(
    run({
      ...key,
      action: 'toggle',
      agent: 'claude',
      enabled: false,
      expectedToken: placement?.toggleToken
    })
  ).rejects.toThrow('Agent placement changed')
  await run({ ...key, action: 'toggle', agent: 'claude', enabled: false })
  await expect(readFile(join(agent, 'SKILL.md'))).rejects.toMatchObject({ code: 'ENOENT' })
  await run({ ...key, action: 'toggle', agent: 'claude', enabled: true })
  expect(await readFile(join(agent, 'SKILL.md'), 'utf8')).toBe('independent')
})

it('only restores the reviewed disabled copy, even when another agent copy is unreadable', async () => {
  const { run, home } = await fixture()
  const parked = join(home, '.claude', '.orca-disabled-skills', 'skills', 'example')
  const active = join(home, '.claude', 'skills', 'example', 'SKILL.md')
  const token = async () =>
    (await run({ scope: 'global', action: 'list' })).skills[0].placements.find(
      (p) => p.agent === 'claude'
    )?.toggleToken
  const enable = (expectedToken?: string) =>
    run({ ...key, action: 'toggle', agent: 'claude', enabled: true, expectedToken })
  const absent = await token()
  await mkdir(parked, { recursive: true })
  await writeFile(join(parked, 'SKILL.md'), 'first copy')
  await expect(enable(absent)).rejects.toThrow('Agent placement changed')
  const first = await token()
  await writeFile(join(parked, 'SKILL.md'), 'changed copy')
  await expect(enable(first)).rejects.toThrow('Agent placement changed')
  await expect(readFile(active)).rejects.toMatchObject({ code: 'ENOENT' })
  await mkdir(join(home, '.cursor', 'skills', 'example'), { recursive: true })
  const current = await token()
  expect(current).toBeDefined()
  await enable(current)
  expect(await readFile(active, 'utf8')).toBe('changed copy')
})

it('keeps history discoverable after reverting a new package to absence and restores it again', async () => {
  const { run, root } = await fixture()
  const newKey = { ...key, name: 'new-skill' }
  const created = await run({
    ...newKey,
    action: 'apply',
    expectedVersion: null,
    files: [text('created')]
  })
  const latest = async () => (await run({ ...newKey, action: 'history' })).snapshots
  const [absent] = await latest()
  await run({
    ...newKey,
    action: 'rollback',
    snapshot: absent.id,
    expectedVersion: created.version
  })
  expect((await run({ scope: 'global', action: 'list' })).historyNames).toEqual(['new-skill'])
  const saved = (await latest()).find((snapshot) => snapshot.version === created.version)!
  await run({ ...newKey, action: 'rollback', snapshot: saved.id, expectedVersion: null })
  const list = await run({ scope: 'global', action: 'list' })
  expect(list.historyNames).toEqual([])
  const shared = list.skills
    .find((skill) => skill.name === newKey.name)
    ?.placements.find((p) => p.agent === 'codex')
  expect(shared).toMatchObject({ state: 'shared', path: join(root, newKey.name) })
  expect((await run({ ...newKey, action: 'read', source: { agent: 'codex' } })).version).toBe(
    created.version
  )
})

it('retains reviewed executable flags across save, reread and rollback on the execution host', async () => {
  const { run } = await fixture()
  const original = await run({ ...key, action: 'read' })
  const script = { ...text('generic binary without a shebang'), path: 'tool', executable: true }
  const created = await run({
    ...key,
    action: 'apply',
    expectedVersion: original.version,
    files: [text('body'), script]
  })
  const replaced = await run({
    ...key,
    action: 'apply',
    expectedVersion: created.version,
    files: [text('body'), { ...script, executable: false }]
  })
  const snapshot = (await run({ ...key, action: 'history' })).snapshots.find(
    (item) => item.version === created.version
  )!
  await run({
    ...key,
    action: 'rollback',
    expectedVersion: replaced.version,
    snapshot: snapshot.id
  })
  const read = await run({ ...key, action: 'read' })
  expect(read.version).toBe(created.version)
  expect(read.files.find((file) => file.path === 'tool')).toEqual(script)
})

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
