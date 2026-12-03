import type { Dirent } from 'node:fs'
import { readdir, readlink, realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, isAbsolute, sep } from 'node:path'
import { buildSkillDiscoverySources } from '../skills/discovery/skill-discovery-sources'
import { SKILL_INSTALL_PROVIDERS } from '../../shared/skills/installation/skill-install-providers'
import { summarizeSkillMarkdown } from '../../shared/skills/discovery/skill-metadata'
import type {
  WorkbenchPlacement,
  WorkbenchScope,
  WorkbenchSkill
} from '../../shared/multihost-skills/workbench-contract'
import { directory, readPackage, statIfPresent, validateName } from './workbench-package'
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
      !isAbsolute(target) &&
      target === relative(agent.root, canonical) &&
      (await directory(canonical))
        ? 'linked'
        : 'external'
  } else if (meta?.isDirectory()) {
    state = 'copy'
  } else if (meta) {
    state = 'external'
  } else if ((await stat(parkedPath(agent, name)))?.isDirectory()) {
    state = 'disabled-copy'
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
  const skills: WorkbenchSkill[] = []
  for (const name of [...names].sort()) {
    const placements: WorkbenchPlacement[] = []
    for (const agent of roots.agents) {
      if (unsafe.has(agent.root) || unsafe.has(dirname(parkedPath(agent, name)))) {
        continue
      }
      const item = await placement(roots, agent, name, entries)
      if (item.state === 'linked') {
        linkedPaths.add(relative(roots.base, item.path).split(sep).join('/'))
      }
      const provider = SKILL_INSTALL_PROVIDERS.find((p) => p.id === agent.agent)
      if (
        item.state === 'absent' &&
        entries.has(join(roots.root, name)) &&
        provider &&
        !(roots.scope === 'global' ? provider.globalSegments : provider.workspaceSegments)
      ) {
        item.state = 'shared'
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
        const packet = await readPackage(path, name)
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
  let git: (name: string) => Pick<WorkbenchSkill, 'gitStatus' | 'dirtyWorktree'> = () => ({
    gitStatus: null,
    dirtyWorktree: null
  })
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
    Object.assign(skill, git(skill.name))
  }
  return { root: roots.root, skills, warnings }
}
