import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { workbenchRoots } from './workbench-roots'
import { setWorkbenchAgentEnabled } from './workbench-agent-runtime'
import { publishCodexSkillConfig } from './workbench-agent-config'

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
