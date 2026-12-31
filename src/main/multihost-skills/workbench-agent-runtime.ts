import { realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import type {
  AgentRuntimeStatus,
  WorkbenchPlacement,
  WorkbenchSkill
} from '../../shared/multihost-skills/workbench-contract'
import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import { resolveCodexCommandAsync } from '../codex-cli/command'
import { getSystemCodexHomePath } from '../codex/configuration/homes/codex-home-paths'
import {
  acquireSkillInstallLock,
  skillInstallLockPath
} from '../skills/transaction-state/skill-install-lock'
import {
  checkCodexSkillConfig,
  prepareCodexSkillConfig,
  publishCodexSkillConfig,
  snapshotCodexSkillConfig
} from './workbench-agent-config'
import { codexSkillReport } from './workbench-agent-probe'
import { placement, selectedAgent, type Roots } from './workbench-inventory'
import { directory, statIfPresent, validateName } from './workbench-package'

async function selectedHome(roots: Roots) {
  if (roots.isolated) {
    throw new Error('Codex is unavailable for an isolated inventory')
  }
  const home = roots.resolveCodexHome
    ? await waitForPromiseWithSignal(roots.resolveCodexHome(), AbortSignal.timeout(1500))
    : process.env.CODEX_HOME?.trim() || getSystemCodexHomePath()
  if (!isAbsolute(home) || !(await statIfPresent(home))?.isDirectory()) {
    throw new Error('Codex home unavailable')
  }
  return home
}

async function selectedCodex(roots: Roots) {
  const home = await selectedHome(roots)
  const command = await resolveCodexCommandAsync({ signal: AbortSignal.timeout(1500) })
  if (!isAbsolute(command)) {
    throw new Error('Codex CLI unavailable')
  }
  return { command, home }
}

function targetPath(roots: Roots, name: string, state?: WorkbenchPlacement['state']) {
  if (state === 'copy') {
    return join(selectedAgent(roots, 'codex').root, name, 'SKILL.md')
  }
  return state === 'shared' || state === 'linked' ? join(roots.root, name, 'SKILL.md') : null
}

export async function readWorkbenchAgentRuntime(roots: Roots, skills: WorkbenchSkill[]) {
  const result = new Map<string, AgentRuntimeStatus>()
  if (roots.isolated || !skills.length) {
    return result
  }
  const targets = new Map<string, string>()
  for (const skill of skills) {
    const state = skill.placements.find((p) => p.agent === 'codex')?.state
    const path = targetPath(roots, skill.name, state)
    if (path && (skill.canonical || state === 'copy')) {
      targets.set(skill.name, path)
    }
  }
  if (!targets.size) {
    return result
  }
  try {
    const { command, home } = await selectedCodex(roots)
    const report = await codexSkillReport(command, home, roots.base)
    for (const [name, path] of targets) {
      result.set(name, report(path))
    }
  } catch {
    for (const name of targets.keys()) {
      result.set(name, { agent: 'codex', state: 'unknown', reason: 'unavailable' })
    }
  }
  return result
}

async function checkedTarget(roots: Roots, name: string) {
  const p = await placement(roots, selectedAgent(roots, 'codex'), name)
  const file = targetPath(roots, name, p.state)
  if (!file || !(await directory(dirname(file)))) {
    throw new Error('Missing Codex skill')
  }
  const info = await statIfPresent(file)
  if (!info?.isFile() || info.nlink !== 1 || (await realpath(file)) !== file) {
    throw new Error('Unsafe Codex skill path')
  }
  return { file, info }
}

export async function setWorkbenchAgentEnabled(
  roots: Roots,
  name: string,
  agent: string,
  enabled: boolean,
  expectedPath: string
): Promise<AgentRuntimeStatus> {
  validateName(name)
  if (agent !== 'codex' || roots.isolated) {
    throw new Error('Native skill control is unavailable for this agent')
  }
  const release = await acquireSkillInstallLock({
    path: skillInstallLockPath(roots.state, join(getSystemCodexHomePath(), 'config.toml'))
  })
  try {
    const { file, info } = await checkedTarget(roots, name)
    if (file !== expectedPath) {
      throw new Error('Codex skill path changed. Refresh and try again.')
    }
    const { command, home } = await selectedCodex(roots)
    const report = async () => (await codexSkillReport(command, home, roots.base))(file)
    const expected = enabled ? 'enabled' : 'disabled'
    const snapshot = await snapshotCodexSkillConfig(home)
    let edits
    try {
      const initial = await report()
      if (initial.state === 'unknown') {
        throw new Error('Codex did not report this skill path')
      }
      if (initial.state === expected) {
        if (snapshot.files.some(({ status }) => status === 'rejected')) {
          throw new Error(
            'Cannot safely read the Codex configuration. Check config.toml and try again.'
          )
        }
        return initial
      }
      edits = await prepareCodexSkillConfig(snapshot, command, file, enabled)
    } finally {
      // A concurrent edit can itself make Codex fail to start or omit the skill.
      await checkCodexSkillConfig(snapshot)
    }
    const current = await checkedTarget(roots, name)
    if (
      current.file !== file ||
      current.info.ino !== info.ino ||
      current.info.dev !== info.dev ||
      current.info.ctimeMs !== info.ctimeMs ||
      (await selectedHome(roots)) !== home
    ) {
      throw new Error('Codex account or skill changed. Refresh and try again.')
    }
    return await publishCodexSkillConfig(edits, async () => {
      const verified = await report()
      if (verified.state !== expected) {
        throw new Error('Codex did not confirm the requested skill state')
      }
      return verified
    })
  } finally {
    await release()
  }
}
