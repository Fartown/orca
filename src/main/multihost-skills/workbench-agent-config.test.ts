import { mkdir, mkdtemp, readFile, realpath, rm, stat, utimes, writeFile } from 'node:fs/promises'
import type * as NodeOs from 'node:os'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, onTestFinished, vi } from 'vitest'
import * as cli from '../codex-cli/command'
import * as server from '../codex/app-server/codex-app-server-session'
import { workbenchRoots } from './workbench-roots'
import { setWorkbenchAgentEnabled } from './workbench-agent-runtime'
import { prepareCodexSkillConfig, publishCodexSkillConfig } from './workbench-agent-config'

vi.mock('node:os', async (original) => ({
  ...(await original<typeof NodeOs>()),
  homedir: () => process.env.HOME
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function codexFixture(
  fixed: 'single' | 'system' | 'selected' | 'other' | null,
  fault?: 'noop' | 'unrelated' | 'stale' | 'legacy'
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-toggle-')))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const system = join(root, '.codex')
  const selected = fixed === 'single' ? system : join(root, 'data', 'codex-runtime-home', 'home')
  vi.stubEnv('HOME', root)
  vi.stubEnv('CODEX_HOME', selected)
  vi.stubEnv('ORCA_USER_DATA_PATH', join(root, 'data'))
  const roots = await workbenchRoots('global', { resolveCodexHome: async () => selected })
  const skill = join(roots.root, 'demo', 'SKILL.md')
  await mkdir(join(roots.root, 'demo'), { recursive: true })
  await writeFile(skill, 'demo')
  const homes = { single: system, system, selected, other: join(root, 'other') }
  for (const home of new Set(Object.values(homes))) {
    await mkdir(home, { recursive: true })
    await writeFile(join(home, 'config.toml'), 'model = "original"\n')
  }
  const disabled = `[[skills.config]]\npath = ${JSON.stringify(skill)}\nenabled = false\n`
  vi.spyOn(cli, 'resolveCodexCommandAsync').mockResolvedValue(join(root, 'codex'))
  vi.spyOn(server, 'runCodexAppServerSession').mockImplementation(async (invocation, body) => {
    const codexHome = fixed ? homes[fixed] : invocation.env!.CODEX_HOME!
    const file = join(codexHome, 'config.toml')
    return body({
      initializeResult: fault === 'legacy' ? {} : { codexHome },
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
        return { data: [{ cwd: root, skills: [{ name: 'demo', path: skill, enabled }] }] }
      }
    })
  })
  return {
    disabled,
    skill,
    system: join(system, 'config.toml'),
    selected: join(selected, 'config.toml'),
    toggle: (enabled: boolean) => setWorkbenchAgentEnabled(roots, 'demo', 'codex', enabled, skill)
  }
}

it.each(['system', 'selected'] as const)(
  'refuses a pinned %s home before touching either config',
  async (fixed) => {
    const { disabled, system, selected, toggle } = await codexFixture(fixed)
    const files = [system, selected]
    const other = '[[skills.config]]\nname = " demo "\nenabled = false\n'
    await writeFile(files[fixed === 'system' ? 0 : 1], disabled)
    await writeFile(
      files[fixed === 'system' ? 1 : 0],
      other + disabled.replace(' = false', ' = true')
    )
    for (const file of files) {
      await utimes(file, 1, 1)
    }
    const snapshot = () =>
      Promise.all(
        files.map(async (file) => [await readFile(file, 'utf8'), (await stat(file)).mtimeMs])
      )
    const before = await snapshot()
    await expect(toggle(true)).rejects.toThrow(/CODEX_HOME/)
    expect(await snapshot()).toEqual(before)
  }
)

it.each([
  '[skills] # keep\n# empty\n',
  '[skills]\nbundled = { enabled = false }\n',
  'model = 2026-01-01\n',
  `[[skills.config]]\npath = "${'x'.repeat(256)}"\nenabled = false\n`
])('round trips a single pinned config without changing %j', async (original) => {
  const { system, disabled, toggle } = await codexFixture('single')
  await writeFile(system, original)
  expect((await toggle(false)).state).toBe('disabled')
  expect(await readFile(system, 'utf8')).toBe(original + disabled)
  expect((await toggle(true)).state).toBe('enabled')
  expect(await readFile(system, 'utf8')).toBe(original)
})

it('preserves comments when enabling a pinned skill through an equivalent path', async () => {
  const { system, skill } = await codexFixture('single')
  await writeFile(
    system,
    [
      '[[skills.config]] # header',
      '# why',
      'path = "~/.agents/skills/demo/./SKILL.md" # path',
      'enabled = false # state',
      '# next',
      '[features]',
      'example = true'
    ].join('\r\n')
  )
  const [edit] = await prepareCodexSkillConfig(dirname(system), 'codex', skill, true)
  expect(edit.after).toBe(
    '# header\r\n# why\r\n# path\r\n# state\r\n# next\r\n[features]\r\nexample = true'
  )
})

it('rejects a pinned edit too large to read back before writing it', async () => {
  const { system, toggle } = await codexFixture('single')
  const large = `#${'é'.repeat(4_194_298)}\n`
  await writeFile(system, large)
  await expect(toggle(false)).rejects.toThrow(/Codex/)
  expect((await readFile(system, 'utf8')) === large).toBe(true)
})

it('accepts a native draft whose last duplicate enables the skill', async () => {
  const { system, selected, disabled, toggle } = await codexFixture(null)
  const enabled = disabled.replace(' = false', ' = true')
  await writeFile(system, disabled + disabled + enabled)
  await writeFile(selected, disabled)
  expect((await toggle(true)).state).toBe('enabled')
  expect(await readFile(system, 'utf8')).toBe(disabled + enabled)
  expect(await readFile(selected, 'utf8')).toBe('')
})

it.each([undefined, 'legacy'] as const)(
  'uses native drafts with or without a reported home (%s)',
  async (fault) => {
    const { system, selected, disabled, toggle } = await codexFixture(null, fault)
    const original = 'model = "original"\n'
    expect((await toggle(false)).state).toBe('disabled')
    for (const file of [system, selected]) {
      expect(await readFile(file, 'utf8')).toBe(original + disabled)
    }
    expect((await toggle(true)).state).toBe('enabled')
    for (const file of [system, selected]) {
      expect(await readFile(file, 'utf8')).toBe(original)
    }
  }
)

it.each([
  [null, 'noop'],
  [null, 'unrelated'],
  ['single', 'stale'],
  ['other', undefined]
] as const)('rejects unsafe toggles (home: %s, fault: %s)', async (fixed, fault) => {
  const { system, selected, toggle } = await codexFixture(fixed, fault)
  await expect(toggle(false)).rejects.toThrow(/Codex/)
  for (const file of [system, selected]) {
    expect(await readFile(file, 'utf8')).toBe('model = "original"\n')
  }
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
