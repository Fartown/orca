import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import type * as NodeOs from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import * as cli from '../codex-cli/command'
import * as server from '../codex/app-server/codex-app-server-session'
import { workbenchRoots } from './workbench-roots'
import { setWorkbenchAgentEnabled } from './workbench-agent-runtime'
import { publishCodexSkillConfig } from './workbench-agent-config'

vi.mock('node:os', async (original) => ({
  ...(await original<typeof NodeOs>()),
  homedir: () => process.env.HOME
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function codexFixture(
  fixed: 'system' | 'selected' | 'other' | null,
  fault?: 'noop' | 'unrelated' | 'stale' | 'startup' | 'concurrent'
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-toggle-')))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const system = join(root, '.codex')
  const selected = join(root, 'data', 'codex-runtime-home', 'home')
  const other = join(root, 'other')
  vi.stubEnv('HOME', root)
  vi.stubEnv('CODEX_HOME', selected)
  vi.stubEnv('ORCA_USER_DATA_PATH', join(root, 'data'))
  const roots = await workbenchRoots('global', { resolveCodexHome: async () => selected })
  const skill = join(roots.root, 'demo', 'SKILL.md')
  await mkdir(join(roots.root, 'demo'), { recursive: true })
  await writeFile(skill, 'demo')
  const homes = { system, selected, other }
  for (const [name, home] of Object.entries(homes)) {
    await mkdir(home, { recursive: true })
    await writeFile(join(home, 'config.toml'), `# keep\nmodel = "${name}"\n`)
  }
  const disabled = `[[skills.config]]\npath = ${JSON.stringify(skill)}\nenabled = false\n`
  vi.spyOn(cli, 'resolveCodexCommandAsync').mockResolvedValue(join(root, 'codex'))
  vi.spyOn(server, 'runCodexAppServerSession').mockImplementation(async (invocation, body) => {
    const codexHome = fixed ? homes[fixed] : invocation.env!.CODEX_HOME!
    const file = join(codexHome, 'config.toml')
    if (fault === 'startup' && invocation.env?.CODEX_HOME !== selected) {
      await writeFile(file, 'model = "concurrent"\n')
    }
    return body({
      initializeResult: { codexHome },
      notify: () => {},
      request: async (method, params) => {
        const contents = await readFile(file, 'utf8')
        if (method === 'skills/config/write') {
          if (fault !== 'noop') {
            const next = params?.enabled ? contents.replace(disabled, '') : contents + disabled
            await writeFile(file, fault === 'unrelated' ? next.replace('model', 'other') : next)
          }
          return {}
        }
        const enabled = fault === 'stale' || !contents.includes(disabled)
        if (fault === 'concurrent' && !enabled) {
          await writeFile(file, 'model = "concurrent"\n')
        }
        return { data: [{ cwd: root, skills: [{ name: 'demo', path: skill, enabled }] }] }
      }
    })
  })
  return {
    skill,
    disabled,
    write: (home: 'system' | 'selected', text: string) =>
      writeFile(join(homes[home], 'config.toml'), text),
    read: (home: keyof typeof homes) => readFile(join(homes[home], 'config.toml'), 'utf8'),
    toggle: (enabled: boolean) => setWorkbenchAgentEnabled(roots, 'demo', 'codex', enabled, skill)
  }
}

it.each([false, true])(
  'preserves explicit skills tables in pinned configs (enable: %s)',
  async (enabled) => {
    const { disabled, write, read, toggle } = await codexFixture('system')
    const system = '[skills]\n'
    const selected = '[skills] # user settings\n# keep this table\n'
    await write('system', system + (enabled ? disabled : ''))
    await write('selected', selected + (enabled ? disabled : ''))
    expect((await toggle(enabled)).state).toBe(enabled ? 'enabled' : 'disabled')
    expect(await read('system')).toBe(system + (enabled ? '' : disabled))
    expect(await read('selected')).toBe(selected + (enabled ? '' : disabled))
  }
)

it('keeps other skills settings through a pinned round trip', async () => {
  const { write, read, toggle } = await codexFixture('selected')
  const original = '[skills]\nbundled = { enabled = false } # keep\n'
  await write('system', original)
  expect((await toggle(false)).state).toBe('disabled')
  expect((await toggle(true)).state).toBe('enabled')
  expect(await read('system')).toBe(original)
})

it.each([
  ['system', '[[skills.config]]\npath = "other"\nenabled = "false"\n'],
  ['selected', '[[skills.config]]\npath = "other"\nenabled = "false"\n'],
  ['selected', '[[skills.config]]\nname = "other"\n'],
  ['system', '[skills.bundled]\nenabled = "false"\n'],
  ['system', 'model = false\n']
] as const)(
  'rejects an unreadable mirror before publishing (fixed home: %s, input: %j)',
  async (fixed, invalid) => {
    const { write, read, toggle } = await codexFixture(fixed)
    const mirror = fixed === 'system' ? 'selected' : 'system'
    const original = await read(fixed)
    await write(mirror, invalid)
    await expect(toggle(false)).rejects.toThrow(/could not process/)
    expect(await read(fixed)).toBe(original)
    expect(await read(mirror)).toBe(invalid)
  }
)

it('overrides a name-based mirror rule only for the requested skill path', async () => {
  const { disabled, write, read, toggle } = await codexFixture('selected')
  const named = '[[skills.config]]\nname = "demo"\nenabled = false\n'
  await write('system', named)
  await write('selected', disabled)
  expect((await toggle(true)).state).toBe('enabled')
  expect(await read('system')).toBe(named + disabled.replace('false', 'true'))
  expect(await read('selected')).toBe('')
})

it('rejects a native edit that leaves a duplicate disabled override in the system config', async () => {
  const { disabled, write, read, toggle } = await codexFixture(null)
  await write('system', disabled + disabled)
  await write('selected', disabled)
  await expect(toggle(true)).rejects.toThrow(/could not process/)
  expect(await read('system')).toBe(disabled + disabled)
  expect(await read('selected')).toBe(disabled)
})

it.each(['system', 'selected'] as const)(
  'enables the same skill through equivalent paths in both configs (fixed home: %s)',
  async (fixed) => {
    const { skill, disabled, write, read, toggle } = await codexFixture(fixed)
    const mirror = fixed === 'system' ? 'selected' : 'system'
    const alias = skill.replace('SKILL.md', './SKILL.md')
    await write(fixed, disabled)
    await write(mirror, `[[skills.config]]\npath = ${JSON.stringify(alias)}\nenabled = false\n`)
    expect((await toggle(true)).state).toBe('enabled')
    expect(await read(fixed)).toBe('')
    expect(await read(mirror)).toBe('')
  }
)

it.each(['system', 'selected'] as const)(
  'leaves both configs intact if either result exceeds the byte limit (fixed home: %s)',
  async (fixed) => {
    const { write, read, toggle } = await codexFixture(fixed)
    const mirror = fixed === 'system' ? 'selected' : 'system'
    const original = await read(fixed)
    const large = `#${'é'.repeat(4_194_298)}\n`
    await write(mirror, large)
    await expect(toggle(false)).rejects.toThrow(/Codex/)
    expect(await read(fixed)).toBe(original)
    expect((await read(mirror)) === large).toBe(true)
  }
)

it('retains comments inside and after a removed skill override', async () => {
  const { skill, disabled, write, read, toggle } = await codexFixture('system')
  await write('system', disabled)
  await write(
    'selected',
    [
      '[[skills.config]] # header',
      '# why',
      `path = ${JSON.stringify(skill)} # path`,
      'enabled = false # state',
      '# next',
      '[features]',
      'example = true'
    ].join('\r\n')
  )
  expect((await toggle(true)).state).toBe('enabled')
  expect(await read('selected')).toBe(
    '# header\r\n# why\r\n# path\r\n# state\r\n# next\r\n[features]\r\nexample = true'
  )
})

it('rejects a native edit that would consume a commented empty skills table', async () => {
  const { write, read, toggle } = await codexFixture(null)
  const original = await read('system')
  const empty = '[skills] # header\n# keep this table\n'
  await write('selected', empty)
  await expect(toggle(false)).rejects.toThrow(/could not process/)
  expect(await read('system')).toBe(original)
  expect(await read('selected')).toBe(empty)
})

it.each([null, 'system', 'selected'] as const)(
  'disables and re-enables both configs without copying account settings (fixed home: %s)',
  async (fixed) => {
    const { disabled, read, toggle } = await codexFixture(fixed)
    expect((await toggle(false)).state).toBe('disabled')
    expect(await read('system')).toBe(`# keep\nmodel = "system"\n${disabled}`)
    expect(await read('selected')).toBe(`# keep\nmodel = "selected"\n${disabled}`)
    expect((await toggle(true)).state).toBe('enabled')
    expect(await read('system')).toBe('# keep\nmodel = "system"\n')
    expect(await read('selected')).toBe('# keep\nmodel = "selected"\n')
  }
)

it.each([
  [null, 'noop', /could not process/],
  [null, 'unrelated', /could not process/],
  ['selected', 'stale', /did not confirm/],
  ['selected', 'startup', /configuration changed\. Refresh/],
  ['selected', 'concurrent', /changed during rollback/],
  ['other', undefined, /could not process/]
] as const)('rejects unsafe toggles (fixed home: %s, fault: %s)', async (fixed, fault, error) => {
  const { read, toggle } = await codexFixture(fixed, fault)
  await expect(toggle(false)).rejects.toThrow(error)
  expect(await read('system')).toBe('# keep\nmodel = "system"\n')
  expect(await read('selected')).toBe(
    fault === 'startup' || fault === 'concurrent'
      ? 'model = "concurrent"\n'
      : '# keep\nmodel = "selected"\n'
  )
  expect(await read('other')).toBe('# keep\nmodel = "other"\n')
})

it('undoes the skill override without replacing a concurrent configuration edit', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-agent-config-')))
  const path = join(root, 'config.toml')
  const mirror = join(root, 'mirror.toml')
  const created = join(root, 'created.toml')
  const before = 'model = "original"\n'
  const after = `${before}[[skills.config]]\npath = "/demo/SKILL.md"\nenabled = false\n`
  try {
    await writeFile(path, before)
    await writeFile(mirror, before)
    await expect(
      publishCodexSkillConfig(
        [
          { path, before, after },
          { path: mirror, before, after },
          { path: created, before: null, after }
        ],
        async () => {
          await writeFile(mirror, 'model = "concurrent"\n')
          return 'disabled'
        }
      )
    ).rejects.toThrow('changed during rollback')
    expect(await readFile(path, 'utf8')).toBe('model = "original"\n')
    expect(await readFile(mirror, 'utf8')).toBe('model = "concurrent"\n')
    await expect(readFile(created)).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

it('refuses to redirect a shared skill toggle to a new Codex copy with the same name', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-agent-config-')))
  try {
    const roots = await workbenchRoots('project', {
      workspacePath: root,
      stateDirectory: join(root, 'state'),
      resolveCodexHome: async () => {
        throw new Error('Unexpected Codex account lookup')
      }
    })
    for (const subdir of ['.agents', '.codex']) {
      const path = join(root, subdir, 'skills', 'demo')
      await mkdir(path, { recursive: true })
      await writeFile(join(path, 'SKILL.md'), subdir)
    }
    const reviewed = join(root, '.agents', 'skills', 'demo', 'SKILL.md')
    await expect(setWorkbenchAgentEnabled(roots, 'demo', 'codex', false, reviewed)).rejects.toThrow(
      'Codex skill path changed'
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
