import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { commitWorkbenchSkills } from './workbench-git'

it('commits the reviewed packages and relative link on a new branch while preserving another staged blob', async () => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'orca-review-skills-'))
  const git = (args: string[]) =>
    gitExecFileAsync(args, { cwd }).then((result) => result.stdout.trimEnd())
  try {
    await git(['init', '-b', 'base'])
    await git(['config', 'user.email', 'skills@example.invalid'])
    await git(['config', 'user.name', 'Skills'])
    await git(['config', 'commit.gpgsign', 'false'])
    await git(['config', 'core.hooksPath', path.join(cwd, '.git', 'empty-hooks')])
    await writeFile(path.join(cwd, 'unrelated'), 'original')
    await git(['add', 'unrelated'])
    await git(['commit', '-m', 'base'])
    const base = await git(['rev-parse', 'HEAD'])
    await writeFile(path.join(cwd, 'unrelated'), 'staged')
    await git(['add', 'unrelated'])
    await writeFile(path.join(cwd, 'unrelated'), 'working')
    const packages = ['one', 'two'].map((name) => ({
      name,
      files: [{ path: 'SKILL.md', encoding: 'utf8' as const, content: name, executable: false }],
      links:
        name === 'one' ? [{ path: '.claude/skills/one', target: '../../.agents/skills/one' }] : []
    }))
    for (const pkg of packages) {
      const dir = path.join(cwd, '.agents', 'skills', pkg.name)
      await mkdir(dir, { recursive: true })
      await writeFile(path.join(dir, 'SKILL.md'), pkg.name)
    }
    const selected = path.join(cwd, '.agents', 'skills', 'one', 'SKILL.md')
    await writeFile(selected, 'staged separately')
    await git(['add', '--', '.agents/skills/one/SKILL.md'])
    await writeFile(selected, 'one')
    await expect(
      commitWorkbenchSkills(
        cwd,
        {
          scope: 'project',
          action: 'commit',
          message: 'separate staged edit',
          skills: [{ name: 'one', expectedVersion: 'a'.repeat(64) }]
        },
        [packages[0]]
      )
    ).rejects.toThrow('separately staged changes')
    expect(await git(['show', ':.agents/skills/one/SKILL.md'])).toBe('staged separately')
    expect(await readFile(selected, 'utf8')).toBe('one')
    await git(['reset', '-q', 'HEAD', '--', '.agents/skills/one/SKILL.md'])
    const escapingLink = { path: '.claude/skills/one', target: '../../../../.agents/skills/one' }
    await expect(
      commitWorkbenchSkills(
        cwd,
        {
          action: 'commit',
          scope: 'project',
          message: 'outside root',
          skills: [{ name: 'one', expectedVersion: 'a'.repeat(64) }]
        },
        [{ ...packages[0], links: [escapingLink] }]
      )
    ).rejects.toThrow('Invalid skill link target')
    expect(await git(['rev-parse', 'HEAD'])).toBe(base)
    const { branch } = await commitWorkbenchSkills(
      cwd,
      {
        action: 'commit',
        scope: 'project',
        message: 'update skills',
        newBranch: 'skill-review',
        skills: packages.map((pkg) => ({ name: pkg.name, expectedVersion: 'a'.repeat(64) }))
      },
      packages
    )
    expect(branch).toBe('skill-review')
    expect(await git(['branch', '--show-current'])).toBe('skill-review')
    expect(await git(['rev-parse', 'base'])).toBe(base)
    expect(await git(['diff', '--name-only', 'base', 'HEAD'])).toBe(
      '.agents/skills/one/SKILL.md\n.agents/skills/two/SKILL.md\n.claude/skills/one'
    )
    expect(await git(['show', 'HEAD:.claude/skills/one'])).toBe('../../.agents/skills/one')
    expect(await git(['ls-tree', 'HEAD', '.claude/skills/one'])).toMatch(/^120000 blob /)
    expect(await git(['show', ':unrelated'])).toBe('staged')
    expect(await readFile(path.join(cwd, 'unrelated'), 'utf8')).toBe('working')
    expect(await git(['diff', '--cached', '--name-only'])).toBe('unrelated')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

it.skipIf(process.platform === 'win32')(
  'retains the prepared index and identifies the published commit if the final index rename fails',
  async () => {
    const cwd = await mkdtemp(path.join(os.tmpdir(), 'orca-skill-index-recovery-'))
    const git = async (args: string[], env: NodeJS.ProcessEnv = process.env) =>
      (await gitExecFileAsync(args, { cwd, env, hostGit: true })).stdout.trim()
    try {
      await git(['init', '-q', '-b', 'base'])
      await git(['config', 'user.name', 'Orca Test'])
      await git(['config', 'user.email', 'orca@example.test'])
      await git(['config', 'commit.gpgsign', 'false'])
      await writeFile(path.join(cwd, 'unrelated'), 'original')
      await git(['add', '--', 'unrelated'])
      await git(['commit', '-qm', 'base'])
      await writeFile(path.join(cwd, 'unrelated'), 'stage this')
      await git(['add', '--', 'unrelated'])
      await writeFile(path.join(cwd, 'unrelated'), 'working only')
      const pkg = {
        name: 'one',
        files: [
          { path: 'SKILL.md', content: 'reviewed', encoding: 'utf8' as const, executable: false }
        ],
        links: []
      }
      const skill = path.join(cwd, '.agents', 'skills', 'one')
      await mkdir(skill, { recursive: true })
      await writeFile(path.join(skill, 'SKILL.md'), 'reviewed')
      const hooks = path.join(cwd, '.git', 'hooks')
      await git(['config', 'core.hooksPath', hooks])
      // Reproduce a filesystem that refuses replacing the real index only after Git advances HEAD.
      await writeFile(
        path.join(hooks, 'post-commit'),
        '#!/bin/sh\nmv .git/index .git/pre-failure-index && mkdir .git/index\n',
        { mode: 0o700 }
      )
      let failure = ''
      try {
        await commitWorkbenchSkills(
          cwd,
          {
            action: 'commit',
            scope: 'project',
            message: 'selected',
            skills: [{ name: 'one', expectedVersion: 'a'.repeat(64) }]
          },
          [pkg]
        )
      } catch (error) {
        failure = String(error)
      }
      const commit = await git(['rev-parse', 'HEAD'])
      expect(failure).toContain(`Git created commit ${commit} on base`)
      const recovery = / is at (.+?recovery\.index)\./.exec(failure)?.[1]
      if (!recovery) {
        throw new Error('Missing recovery path')
      }
      expect(await git(['show', ':unrelated'], { ...process.env, GIT_INDEX_FILE: recovery })).toBe(
        'stage this'
      )
      expect(
        await git(['diff', '--cached', '--name-only'], { ...process.env, GIT_INDEX_FILE: recovery })
      ).toBe('unrelated')
      expect(await readFile(path.join(cwd, 'unrelated'), 'utf8')).toBe('working only')
      await expect(readFile(path.join(cwd, '.git', 'index.lock'))).rejects.toMatchObject({
        code: 'ENOENT'
      })
    } finally {
      await rm(cwd, { recursive: true, force: true })
    }
  }
)
