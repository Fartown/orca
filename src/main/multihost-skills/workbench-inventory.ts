import type { Dirent } from 'node:fs'
import { readdir, readlink, realpath, symlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, isAbsolute, sep, toNamespacedPath } from 'node:path'
import { createNativeSkillAlias } from '../skills/filesystem/skill-native-alias'
import { buildSkillDiscoverySources } from '../skills/discovery/skill-discovery-sources'
import { SKILL_INSTALL_PROVIDERS } from '../../shared/skills/installation/skill-install-providers'
import { summarizeSkillMarkdown } from '../../shared/skills/discovery/skill-metadata'
import type {
  WorkbenchPlacement,
  WorkbenchScope,
  WorkbenchSkill
} from '../../shared/multihost-skills/workbench-contract'
import { directory, statIfPresent, validateName } from './workbench-package'
import { readHostPackage } from './workbench-windows-modes'
import { workbenchGitStatus } from './workbench-git-read'

export type HostContext = {
  workspacePath?: string
  homeDirectory?: string
  stateDirectory?: string
}
export type AgentRoot = { agent: string; label: string; root: string }
export async function workbenchRoots(scope: WorkbenchScope, context: HostContext) {
  const rawHome = context.homeDirectory ?? homedir()
  const home = await realpath(rawHome)
  const physicalHomePath = (path: string) => {
    const rel = relative(rawHome, path)
    return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) ? path : join(home, rel)
  }
  if (scope === 'project' && !context.workspacePath) {
    throw new Error('A registered project is required')
  }
  const base = scope === 'project' ? await realpath(context.workspacePath!) : home
  const root = join(base, '.agents', 'skills')
  const kind = scope === 'project' ? 'repo' : 'home'
  const sources = buildSkillDiscoverySources({
    homeDir: home,
    cwd: base,
    includeCwd: scope === 'project',
    ...(context.homeDirectory ? { providerRootOverrides: {}, pathApi: { basename, join } } : {})
  })
  const agents: AgentRoot[] = []
  for (const s of sources.filter((s) => s.owner && s.sourceKind === kind)) {
    const provider = SKILL_INSTALL_PROVIDERS.find((p) => p.id === s.owner)
    const owner = String(s.owner)
    const agent = agents.some((row) => row.agent === owner) ? s.id : owner
    agents.push({
      agent,
      label: agent === owner ? (provider?.displayName ?? owner) : s.label,
      root: physicalHomePath(s.path)
    })
  }
  return {
    scope,
    base,
    root,
    installRoot: join(scope === 'project' ? context.workspacePath! : rawHome, '.agents', 'skills'),
    agents,
    state: context.stateDirectory
      ? join(await realpath(dirname(context.stateDirectory)), basename(context.stateDirectory))
      : join(home, '.local', 'state', 'orca', 'skill-installs')
  }
}
export type Roots = Awaited<ReturnType<typeof workbenchRoots>>
export function parkedPath(agent: AgentRoot, name: string) {
  return join(dirname(agent.root), '.orca-disabled-skills', basename(agent.root), name)
}
export function relativeSkillLink(agentDirectory: string, canonical: string) {
  const link = relative(agentDirectory, canonical)
  if (relative(agentDirectory, dirname(canonical)) === '' || isAbsolute(link)) {
    throw new Error('This placement cannot use a separate relative skill link')
  }
  return link
}
export function matchesSkillLink(agentDirectory: string, canonical: string, target: string) {
  if (isAbsolute(target)) {
    return (
      process.platform === 'win32' &&
      relative(toNamespacedPath(canonical), toNamespacedPath(target)) === ''
    )
  }
  return target === relative(agentDirectory, canonical)
}

export async function createWorkbenchLink(target: string, canonical: string, finalPath = target) {
  if (process.platform === 'win32') {
    return createNativeSkillAlias(canonical, target)
  }
  // A staged POSIX link must already be relative to its final parent.
  await symlink(relativeSkillLink(dirname(finalPath), canonical), target, 'dir')
}

export function selectedAgent(roots: Roots, agent: string) {
  const match = roots.agents.find((a) => a.agent === agent)
  if (!match) {
    throw new Error('Unknown agent')
  }
  return match
}

export async function placement(
  roots: Roots,
  agent: AgentRoot,
  name: string,
  entries?: ReadonlyMap<string, Dirent>
): Promise<WorkbenchPlacement> {
  const path = join(agent.root, name)
  if (relative(roots.root, agent.root) === '') {
    return { agent: agent.agent, label: agent.label, path, state: 'shared' }
  }
  const stat = async (file: string) =>
    entries ? entries.get(file) : (await directory(dirname(file))) ? statIfPresent(file) : null
  const meta = await stat(path)
  let state: WorkbenchPlacement['state'] = 'absent'
  if (meta?.isSymbolicLink()) {
    const canonical = join(roots.root, name)
    const target = await readlink(path)
    state =
      matchesSkillLink(agent.root, canonical, target) && (await directory(canonical))
        ? 'linked'
        : 'external'
    if (state === 'linked' && isAbsolute(target)) {
      return { agent: agent.agent, label: agent.label, path, state, nonGitLink: true }
    }
  } else if (meta?.isDirectory()) {
    state = 'copy'
  } else if (meta) {
    state = 'external'
  } else if ((await stat(parkedPath(agent, name)))?.isDirectory()) {
    state = 'disabled-copy'
  }
  if (state === 'absent') {
    const provider = SKILL_INSTALL_PROVIDERS.find((p) => p.id === agent.agent)
    const canonical = join(roots.root, name)
    if (
      provider &&
      !(roots.scope === 'global' ? provider.globalSegments : provider.workspaceSegments) &&
      (await stat(canonical))?.isDirectory()
    ) {
      return { agent: agent.agent, label: agent.label, path: canonical, state: 'shared' }
    }
  }
  return { agent: agent.agent, label: agent.label, path, state }
}

export async function listWorkbench(roots: Roots, selectedName?: string) {
  const warnings: string[] = []
  const names = new Set<string>()
  const rootsToScan = [
    roots.root,
    ...roots.agents.flatMap((a) => [a.root, dirname(parkedPath(a, '_'))])
  ]
  const unsafe = new Set<string>()
  const entries = new Map<string, Dirent>()
  for (const folder of new Set(rootsToScan)) {
    try {
      if (!(await directory(folder))) {
        continue
      }
      for (const entry of await readdir(folder, { withFileTypes: true })) {
        if (selectedName && selectedName !== entry.name) {
          continue
        }
        if (entry.name.startsWith('.') || !(entry.isDirectory() || entry.isSymbolicLink())) {
          continue
        }
        try {
          validateName(entry.name)
        } catch {
          continue
        }
        names.add(entry.name)
        entries.set(join(folder, entry.name), entry)
      }
    } catch (error) {
      unsafe.add(folder)
      warnings.push(String(error))
    }
  }
  const linkedPaths = new Set<string>()
  const agentPaths = new Map<WorkbenchPlacement, string>()
  const hiddenWhenUntracked = new Set<WorkbenchPlacement>()
  const skills: WorkbenchSkill[] = []
  for (const name of [...names].sort()) {
    const placements: WorkbenchPlacement[] = []
    for (const agent of roots.agents) {
      if (unsafe.has(agent.root) || unsafe.has(dirname(parkedPath(agent, name)))) {
        continue
      }
      const item = await placement(roots, agent, name, entries)
      const alias = relative(roots.base, join(agent.root, name)).split(sep).join('/')
      agentPaths.set(item, alias)
      if (item.state === 'linked' && !item.nonGitLink) {
        linkedPaths.add(alias)
      }
      // Only surface empty placements for actual install roots, plus Codex's known legacy root.
      if (
        item.state !== 'absent' ||
        SKILL_INSTALL_PROVIDERS.some(
          (p) =>
            p.id === agent.agent &&
            (p.id === 'codex' ||
              (roots.scope === 'global' ? p.globalSegments : p.workspaceSegments))
        )
      ) {
        placements.push(item)
      } else if (roots.scope === 'project') {
        placements.push(item)
        hiddenWhenUntracked.add(item)
      }
    }
    const canonical = !unsafe.has(roots.root) && entries.has(join(roots.root, name))
    const copy = placements.find((p) => p.state === 'copy')
    const row: WorkbenchSkill = {
      name,
      canonical,
      placements,
      description: null,
      version: null,
      fileCount: 0,
      updatedAt: null,
      gitStatus: null,
      dirtyWorktree: null
    }
    try {
      const path = canonical ? join(roots.root, name) : copy?.path
      if (path) {
        const packet = await readHostPackage(roots.state, path, name)
        const md = packet.files.find((f) => f.path === 'SKILL.md')
        row.description =
          md?.encoding === 'utf8' ? summarizeSkillMarkdown(md.content).description : null
        row.version = canonical ? packet.version : null
        row.updatedAt = packet.updatedAt
        row.fileCount = packet.files.length
      }
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'Package needs SKILL.md' &&
        !placements.some((p) => p.state === 'disabled-copy')
      ) {
        continue
      }
      row.error = String(error)
    }
    skills.push(row)
  }
  let git: Awaited<ReturnType<typeof workbenchGitStatus>> | undefined
  if (roots.scope === 'project') {
    try {
      git = await workbenchGitStatus(roots, linkedPaths)
    } catch (error) {
      if (!String(error).includes('not a git repository')) {
        warnings.push(String(error))
      }
    }
  }
  for (const skill of skills) {
    if (git) {
      Object.assign(skill, git.status(skill.name))
      for (const placement of skill.placements) {
        const file = agentPaths.get(placement)!
        placement.trackedLink = git.priorLinks.has(file)
        if (!git.ignored.has(file)) {
          placement.repoRelativePath = git.prefix + file
        }
      }
    }
    skill.placements = skill.placements.filter((p) => !hiddenWhenUntracked.has(p) || p.trackedLink)
  }
  return { root: roots.root, skills, warnings, reviewedCommitLinks: Boolean(git) }
}
