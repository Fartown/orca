import type { Dirent } from 'node:fs'
import { readdir, readlink, realpath, symlink } from 'node:fs/promises'
import { basename, dirname, join, relative, isAbsolute, sep, toNamespacedPath } from 'node:path'
import { createNativeSkillAlias } from '../skills/filesystem/skill-native-alias'
import { SKILL_INSTALL_PROVIDERS } from '../../shared/skills/installation/skill-install-providers'
import { summarizeSkillMarkdown } from '../../shared/skills/discovery/skill-metadata'
import type {
  WorkbenchPlacement,
  WorkbenchSkill
} from '../../shared/multihost-skills/workbench-contract'
import { directory, statIfPresent, validateName } from './workbench-package'
import { readHostPackage } from './workbench-windows-modes'
import { workbenchGitStatus } from './workbench-git-read'

import type { AgentRoot, Roots } from './workbench-roots'
export { workbenchRoots, type HostContext, type Roots, type AgentRoot } from './workbench-roots'
export function parkedPath(agent: AgentRoot, name: string) {
  return join(dirname(agent.root), '.orca-disabled-skills', basename(agent.root), name)
}
export function disabledRoot(roots: Roots) {
  return join(dirname(roots.root), '.orca-disabled-skills', 'skills')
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
    const standard = matchesSkillLink(agent.root, canonical, target)
    const managed = (await stat(canonical))?.isDirectory()
    const parked = !managed && (await stat(join(disabledRoot(roots), name)))?.isDirectory()
    const alias =
      !standard &&
      isAbsolute(target) &&
      basename(target) === name &&
      (await realpath(dirname(target)).catch(() => null)) === roots.root
    state = (managed || parked) && (standard || alias) ? 'linked' : 'external'
    if (state === 'linked' && (alias || isAbsolute(target))) {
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
    disabledRoot(roots),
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
      let item: WorkbenchPlacement
      try {
        item = await placement(roots, agent, name, entries)
      } catch (error) {
        placements.push({
          agent: agent.agent,
          label: agent.label,
          path: join(agent.root, name),
          state: 'external',
          error: String(error)
        })
        continue
      }
      if (entries.has(item.path) && entries.has(parkedPath(agent, name))) {
        item.parkedConflict = parkedPath(agent, name)
      }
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
    const entry = entries.get(join(roots.root, name))
    const canonical = !unsafe.has(roots.root) && !!entry
    const hasParked = entries.has(join(disabledRoot(roots), name))
    const parked = !canonical && hasParked
    const copy =
      placements.find((p) => p.state === 'copy') ??
      placements.find((p) => p.state === 'disabled-copy')
    const row: WorkbenchSkill = {
      name,
      canonical,
      ...(canonical && hasParked ? { parkedConflict: join(disabledRoot(roots), name) } : {}),
      sharedEnabled: canonical ? true : parked ? false : undefined,
      placements,
      description: null,
      version: null,
      fileCount: 0,
      updatedAt: null,
      gitStatus: null,
      dirtyWorktree: null
    }
    try {
      if (unsafe.has(roots.root)) {
        throw new Error('The shared Skill directory is inaccessible')
      }
      const path = canonical
        ? join(roots.root, name)
        : parked
          ? join(disabledRoot(roots), name)
          : copy?.state === 'disabled-copy'
            ? parkedPath(selectedAgent(roots, copy.agent), name)
            : copy?.path
      if (path) {
        const target = parked
          ? join(roots.root, name)
          : !canonical && copy?.state === 'disabled-copy'
            ? copy.path
            : path
        const packet = await readHostPackage(roots.state, path, name, undefined, target)
        const md = packet.files.find((f) => f.path === 'SKILL.md')
        row.description =
          md?.encoding === 'utf8' ? summarizeSkillMarkdown(md.content).description : null
        row.version = canonical ? packet.version : null
        if (parked && packet.version) {
          row.parkedVersion = packet.version
        }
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
      row.problem = entry?.isSymbolicLink()
        ? 'link'
        : row.error.includes('Unsupported skill entry')
          ? 'unsupported'
          : 'unreadable'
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
        const file = agentPaths.get(placement)
        if (!file) {
          continue
        }
        placement.trackedLink = git.priorLinks.has(file)
        if (!git.ignored.has(file)) {
          placement.repoRelativePath = git.prefix + file
        }
      }
    }
    skill.placements = skill.placements.filter((p) => !hiddenWhenUntracked.has(p) || p.trackedLink)
  }
  return {
    root: roots.root,
    skills,
    warnings,
    reviewedCommitLinks: Boolean(git),
    supportsManagement: true
  }
}
