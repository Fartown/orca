import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  symlink,
  unlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { expect, it } from 'vitest'
import type { WorkbenchCommitLink } from '../../shared/multihost-skills/workbench-contract'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { runSkillWorkbench } from './workbench-service'

it.skipIf(process.platform === 'win32')(
  'commits the reviewed link operations in a nested project, including a removed shared-agent alias',
  async () => {
    const home = await realpath(await mkdtemp(join(tmpdir(), 'orca-skill-link-intent-')))
    const workspace = join(home, 'project')
    const canonical = join(workspace, '.agents/skills/one')
    const alias = (folder: string) => join(workspace, folder, 'skills', 'one')
    const create = async (file: string) => {
      await mkdir(dirname(file), { recursive: true })
      await symlink(relative(dirname(file), canonical), file, 'dir')
    }
    const git = async (...args: string[]) =>
      (await gitExecFileAsync(args, { cwd: workspace, hostGit: true })).stdout.trim()
    const context = {
      homeDirectory: home,
      workspacePath: workspace,
      stateDirectory: join(home, 'state')
    }
    const list = async () =>
      (await runSkillWorkbench({ action: 'list', scope: 'project' }, context)).skills[0]
    try {
      await mkdir(canonical, { recursive: true })
      await gitExecFileAsync(['init', '-qb', 'main'], { cwd: home, hostGit: true })
      await git('config', 'user.name', 'Workbench')
      await git('config', 'user.email', 'skill@example.invalid')
      await git('config', 'commit.gpgsign', 'false')
      await git('config', 'core.hooksPath', join(home, '.git', 'empty-hooks'))
      await writeFile(join(canonical, 'SKILL.md'), 'original')
      await writeFile(join(workspace, '.gitignore'), '.claude/skills/\n.codex/skills/\n')
      const codex = alias('.codex')
      const claude = alias('.claude')
      const cursor = alias('.cursor')
      const ownRoot = alias('.continue')
      await create(codex)
      await create(claude)
      await create(cursor)
      await git('add', '.agents', '.gitignore')
      await git('add', '-f', '.codex/skills/one')
      await git('commit', '-qm', 'base')
      const base = await git('rev-parse', 'HEAD')
      await writeFile(join(canonical, 'SKILL.md'), 'reviewed')
      const fresh = await list()
      const select = (
        agent: string,
        repoRelativePath: string,
        action: WorkbenchCommitLink['action']
      ) => ({ agent, repoRelativePath, action })
      const codexPath = 'project/.codex/skills/one'
      const commit = (links: WorkbenchCommitLink[]) =>
        runSkillWorkbench(
          {
            scope: 'project',
            action: 'commit',
            message: 'selected links',
            skills: [{ name: 'one', expectedVersion: fresh.version!, links }]
          },
          context
        )
      expect(fresh.placements.find((p) => p.agent === 'codex')).toMatchObject({
        state: 'linked',
        trackedLink: true,
        repoRelativePath: codexPath
      })
      const ignored = fresh.placements.find((p) => p.agent === 'claude')
      expect(ignored).toMatchObject({ state: 'linked', trackedLink: false })
      expect(ignored?.repoRelativePath).toBeUndefined()
      await unlink(codex)
      await expect(commit([select('codex', codexPath, 'link')])).rejects.toThrow(
        'reviewed skill link changed'
      )
      const removed = (await list()).placements.find((p) => p.agent === 'codex')
      expect(removed).toMatchObject({
        state: 'shared',
        path: canonical,
        trackedLink: true,
        repoRelativePath: codexPath
      })
      await create(codex)
      await expect(commit([select('codex', codexPath, 'remove')])).rejects.toThrow(
        'reviewed skill link changed'
      )
      await unlink(codex)

      await writeFile(
        join(workspace, '.gitignore'),
        '.claude/skills/\n.codex/skills/\n.cursor/skills/\n'
      )
      await expect(
        commit([select('cursor', 'project/.cursor/skills/one', 'link')])
      ).rejects.toThrow('now ignored')
      await expect(commit([select('codex', 'project/.other/one', 'remove')])).rejects.toThrow(
        'link path changed'
      )
      expect(await git('rev-parse', 'HEAD')).toBe(base)
      await create(ownRoot)
      await git('add', '.continue/skills/one')
      await unlink(ownRoot)
      const indexOnly = (await list()).placements.find((p) => p.agent === 'continue')
      expect(indexOnly).toMatchObject({
        state: 'absent',
        trackedLink: true,
        repoRelativePath: 'project/.continue/skills/one'
      })
      await commit([
        select('codex', codexPath, 'remove'),
        select('continue', 'project/.continue/skills/one', 'remove')
      ])
      expect(await git('diff', '--name-only', base, 'HEAD')).toBe(
        'project/.agents/skills/one/SKILL.md\nproject/.codex/skills/one'
      )
      expect(await git('diff', '--cached', '--name-only')).toBe('')
      expect(await readFile(join(canonical, 'SKILL.md'), 'utf8')).toBe('reviewed')

      await writeFile(join(canonical, 'SKILL.md'), 'old client')
      const legacyVersion = (await list()).version!
      await runSkillWorkbench(
        {
          scope: 'project',
          action: 'commit',
          message: 'legacy agent selection',
          skills: [{ name: 'one', expectedVersion: legacyVersion, agents: ['claude'] }]
        },
        context
      )
      expect(await git('show', '--format=', '--name-only', 'HEAD')).toBe(
        'project/.agents/skills/one/SKILL.md'
      )
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  }
)
