import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { commitWorkbenchSkills } from './workbench-git'
import { publishWorkbenchCommit } from './workbench-publish'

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
        name === 'one'
          ? [{ path: '.claude/skills/one', target: '../../.agents/skills/one' }]
          : [{ path: '.claude/skills/two', target: null }]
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
    const linkTarget = path.join(cwd, '.git', 'test-link-target')
    await writeFile(linkTarget, '../../.agents/skills/two')
    const stagedLink = await git(['hash-object', '-w', linkTarget])
    await git(['update-index', '--add', '--cacheinfo', `120000,${stagedLink},.claude/skills/two`])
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

it('publishes only reviewed Git paths after hooks, with the final selected blobs in the real index', async () => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'orca-skill-hook-scope-'))
  const git = async (...args: string[]) =>
    (await gitExecFileAsync(args, { cwd, hostGit: true })).stdout
  const skill = '.agents/skills/one'
  const message = 'reviewed selection'
  const expectedVersion = 'a'.repeat(64)
  const selected = [{ name: 'one', expectedVersion }]
  const data = (file: string, content: string) => ({
    path: file,
    content,
    encoding: 'utf8' as const,
    executable: false
  })
  const pkg = {
    name: 'one',
    links: [],
    files: [
      data('SKILL.md', 'draft\n'),
      data('guide.txt', 'line\r\n'),
      data('build.cache', 'ignored')
    ]
  }
  const request = {
    action: 'commit' as const,
    scope: 'project' as const,
    skills: selected,
    message
  }
  try {
    await git('init', '-qb', 'main')
    await git('config', 'user.name', 'Workbench')
    await git('config', 'user.email', 'skills@example.invalid')
    await git('config', 'commit.gpgsign', 'false')
    const hooks = path.join(cwd, 'project-hooks')
    await mkdir(hooks)
    await git('config', 'core.hooksPath', hooks)
    await writeFile(path.join(cwd, '.gitignore'), '*.cache\nproject-hooks/\n')
    await writeFile(path.join(cwd, '.gitattributes'), '*.txt text eol=crlf\n')
    await writeFile(path.join(cwd, 'notes'), 'base')
    await git('add', '.gitignore', '.gitattributes', 'notes')
    await git('commit', '-qm', 'base')
    const base = (await git('rev-parse', 'HEAD')).trim()
    await git('tag', 'main')
    await writeFile(path.join(cwd, 'notes'), 'separately staged')
    await git('add', 'notes')
    await writeFile(path.join(cwd, 'notes'), 'separate working copy')
    await mkdir(path.join(cwd, skill), { recursive: true })
    for (const file of pkg.files) {
      await writeFile(path.join(cwd, skill, file.path), file.content)
    }
    const hook = path.join(hooks, 'pre-commit')
    await writeFile(hook, '#!/bin/sh\ngit add notes\n', { mode: 0o700 })
    await expect(
      commitWorkbenchSkills(cwd, { ...request, newBranch: 'only-skills' }, [pkg])
    ).rejects.toThrow(/outside the reviewed skill files/)
    expect((await git('symbolic-ref', 'HEAD')).trim()).toBe('refs/heads/main')
    expect((await git('rev-parse', 'HEAD')).trim()).toBe(base)
    expect(await git('branch', '--list', 'only-skills')).toBe('')
    expect(await git('show', ':notes')).toBe('separately staged')

    await writeFile(
      hook,
      '#!/bin/sh\nprintf "formatted\\n" > .agents/skills/one/SKILL.md\ngit add .agents/skills/one/SKILL.md\n'
    )
    const result = await commitWorkbenchSkills(cwd, request, [pkg])
    expect(result.branch).toBe('main')
    expect(result.commit).toBe((await git('rev-parse', 'refs/heads/main')).trim())
    expect((await git('rev-parse', 'refs/tags/main')).trim()).toBe(base)
    expect(await git('ls-tree', '--name-only', '-r', 'HEAD', '--', skill)).toBe(
      `${skill}/SKILL.md\n${skill}/guide.txt\n`
    )
    expect(await git('show', `HEAD:${skill}/guide.txt`)).toBe('line\n')
    expect(await git('show', `HEAD:${skill}/SKILL.md`)).toBe('formatted\n')
    expect(await git('show', `:${skill}/SKILL.md`)).toBe('formatted\n')
    expect(await git('diff', '--cached', '--name-only')).toBe('notes\n')
    expect(await readFile(path.join(cwd, 'notes'), 'utf8')).toBe('separate working copy')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

it('creates the initial commit, then allows a detached worktree to commit on a new branch', async () => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'orca-skill-root-commit-'))
  const git = async (...args: string[]) =>
    (await gitExecFileAsync(args, { cwd, hostGit: true })).stdout.trim()
  const request = {
    action: 'commit' as const,
    scope: 'project' as const,
    message: 'first skill',
    skills: [{ name: 'one', expectedVersion: 'a'.repeat(64) }]
  }
  const dir = path.join(cwd, '.agents', 'skills', 'one')
  const pkg = (content: string) => ({
    name: 'one',
    links: [],
    files: [{ path: 'SKILL.md', encoding: 'utf8' as const, executable: false, content }]
  })
  try {
    await git('init', '-qb', 'main')
    await git('config', 'user.name', 'Workbench')
    await git('config', 'user.email', 'skills@example.invalid')
    await git('config', 'commit.gpgsign', 'false')
    await git('config', 'core.hooksPath', path.join(cwd, '.git', 'empty-hooks'))
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, 'SKILL.md'), 'initial')
    const first = await commitWorkbenchSkills(cwd, request, [pkg('initial')])
    expect(first.branch).toBe('main')
    expect(await git('rev-list', '--parents', '-1', first.commit)).toBe(first.commit)
    await git('checkout', '-q', '--detach', first.commit)
    await writeFile(path.join(dir, 'SKILL.md'), 'revised')
    await expect(commitWorkbenchSkills(cwd, request, [pkg('revised')])).rejects.toThrow(
      'detached HEAD'
    )
    const next = await commitWorkbenchSkills(cwd, { ...request, newBranch: 'review' }, [
      pkg('revised')
    ])
    expect(next.branch).toBe('review')
    expect(await git('rev-parse', 'refs/heads/main')).toBe(first.commit)
    expect(await git('log', '-1', '--format=%P', next.commit)).toBe(first.commit)
    expect(await git('diff', '--cached', '--name-only')).toBe('')
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

it('rejects a different checkout or commit at publication without changing remote refs', async () => {
  const cwd = await mkdtemp(path.join(os.tmpdir(), 'orca-skill-publish-'))
  const git = (...args: string[]) =>
    gitExecFileAsync(args, { cwd }).then((result) => result.stdout.trimEnd())
  try {
    vi.stubEnv('GIT_ALLOW_PROTOCOL', 'file')
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    vi.stubEnv('GIT_CONFIG_GLOBAL', path.join(cwd, 'empty-config'))
    await git('init', '-b', 'reviewed')
    await git('init', '--bare', 'target.git')
    await git('remote', 'add', 'origin', path.join(cwd, 'target.git'))
    const commit = () =>
      git(
        '-c',
        'user.name=Tester',
        '-c',
        'user.email=skills@example.invalid',
        'commit',
        '--allow-empty',
        '-m',
        'update'
      )
    await commit()
    const reviewed = await git('rev-parse', 'HEAD')
    const publish = () =>
      publishWorkbenchCommit(cwd, {
        scope: 'project',
        action: 'publish',
        branch: 'reviewed',
        commit: reviewed
      })
    await git('switch', '-c', 'other')
    await expect(publish()).rejects.toThrow('changed')
    await git('switch', 'reviewed')
    await publish()
    await commit()
    await expect(publish()).rejects.toThrow('changed')
    expect(
      await git(
        '--git-dir=target.git',
        'for-each-ref',
        '--format=%(refname) %(objectname)',
        'refs/heads'
      )
    ).toBe(`refs/heads/reviewed ${reviewed}`)
  } finally {
    vi.unstubAllEnvs()
    await rm(cwd, { recursive: true, force: true })
  }
})
