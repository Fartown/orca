import { realpath } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, isAbsolute, sep } from 'node:path'
import { buildSkillDiscoverySources } from '../skills/discovery/skill-discovery-sources'
import { SKILL_INSTALL_PROVIDERS } from '../../shared/skills/installation/skill-install-providers'
import type { WorkbenchScope } from '../../shared/multihost-skills/workbench-contract'
export type HostContext = {
  workspacePath?: string
  homeDirectory?: string
  resolveCodexHome?: () => Promise<string>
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
    isolated: !!context.homeDirectory,
    resolveCodexHome: context.resolveCodexHome,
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
