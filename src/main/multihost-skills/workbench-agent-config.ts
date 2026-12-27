import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse, type TomlTable, type TomlValue } from 'smol-toml'
import { readHostCodexManagedHomeVerdict } from '../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import {
  getOrcaUserDataPath,
  getSystemCodexHomePath,
  resolveOrcaManagedCodexHomePath
} from '../codex/configuration/homes/codex-home-paths'
import {
  createAgentConfig,
  readAgentConfigText,
  removeAgentConfigIfUnchanged,
  writeAgentConfigIfUnchanged
} from '../mcp-servers/agent-configs/agent-config-file-write'
import { newHeldPathOf } from '../mcp-servers/agent-configs/agent-config-held-recovery'
import { directory, safeBytes, statIfPresent } from './workbench-package'
import { runCodexProbe } from './workbench-agent-probe'

type Edit = { path: string; before: string | null; after: string }
const permissions = { mode: 0o600 }

function table(value: TomlValue): value is TomlTable {
  return typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
}

function settingsExceptSkill(contents: string, path: string) {
  const config = parse(contents, { integersAsBigInt: 'asNeeded' })
  const skills = config.skills
  if (table(skills) && Array.isArray(skills.config)) {
    skills.config = skills.config.filter((item) => {
      if (!table(item) || item.path !== path) {
        return true
      }
      if (Object.keys(item).some((key) => key !== 'path' && key !== 'enabled')) {
        throw new Error('Unexpected fields in the Codex skill setting')
      }
      return false
    })
    if (!skills.config.length) {
      delete skills.config
    }
    if (!Object.keys(skills).length) {
      delete config.skills
    }
  }
  return config
}

async function configContents(path: string) {
  if (!(await statIfPresent(path))) {
    return null
  }
  const { bytes } = await safeBytes(path, 8 * 1024 * 1024)
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
}

async function configPaths(home: string) {
  const system = getSystemCodexHomePath()
  const selected = join(await realpath(home), 'config.toml')
  if (relative(home, system) === '') {
    return [selected]
  }
  if (relative(home, resolveOrcaManagedCodexHomePath()) !== '') {
    const managedAccountsRoot = join(getOrcaUserDataPath(), 'codex-accounts')
    if (!(await statIfPresent(managedAccountsRoot))) {
      return [selected]
    }
    const ownership = await readHostCodexManagedHomeVerdict({
      candidatePath: home,
      managedAccountsRoot,
      systemCodexHomePath: system
    })
    if (ownership.kind === 'indeterminate') {
      throw ownership.error
    }
    if (ownership.kind !== 'owned') {
      return [selected]
    }
  }
  // Managed homes receive ordinary settings from the system config on the next launch.
  if (!(await statIfPresent(system))) {
    await mkdir(system, { mode: 0o700 })
  }
  return [...new Set([join(await realpath(system), 'config.toml'), selected])]
}

export async function prepareCodexSkillConfig(
  home: string,
  command: string,
  skillPath: string,
  enabled: boolean
): Promise<Edit[]> {
  const paths = await configPaths(home)
  const edits: Edit[] = []
  const scratch = await mkdtemp(join(tmpdir(), 'orca-codex-skill-'))
  try {
    const file = join(await realpath(scratch), 'config.toml')
    // The native writer has no expectedVersion. Stage its output, then publish by content.
    await runCodexProbe(command, scratch, async (rpc) => {
      for (const path of paths) {
        const before = await configContents(path)
        const otherSettings = settingsExceptSkill(before ?? '', skillPath)
        await writeFile(file, before ?? '', permissions)
        await rpc.request('skills/config/write', { path: skillPath, enabled })
        const after = await configContents(file)
        if (
          after === null ||
          !isDeepStrictEqual(otherSettings, settingsExceptSkill(after, skillPath))
        ) {
          throw new Error('Codex changed unrelated settings')
        }
        edits.push({ path, before, after })
      }
    })
    return edits
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function stillCurrent(path: string, contents: string | null) {
  return (await directory(dirname(path))) && (await configContents(path)) === contents
}

async function replaceConfig(path: string, expected: string | null, next: string | null) {
  if (!(await stillCurrent(path, expected))) {
    return false
  }
  if (expected === null) {
    // A missing file may be held by a live publisher or awaiting crash recovery.
    return (
      next !== null && (await readAgentConfigText(path)) === null && createAgentConfig(path, next)
    )
  }
  return next === null
    ? removeAgentConfigIfUnchanged(path, expected, { held: newHeldPathOf(path), emptyText: '' })
    : writeAgentConfigIfUnchanged(path, next, expected)
}

export async function publishCodexSkillConfig<T>(
  edits: Edit[],
  verify: () => Promise<T>
): Promise<T> {
  const written: Edit[] = []
  try {
    for (const edit of edits) {
      const { path, before, after } = edit
      if (after === (before ?? '')) {
        continue
      }
      if (!(await replaceConfig(path, before, after))) {
        throw new Error('Codex configuration changed. Refresh and try again.')
      }
      written.push(edit)
    }
    const result = await verify()
    for (const { path, before, after } of edits) {
      if (!(await stillCurrent(path, after === (before ?? '') ? before : after))) {
        throw new Error('Codex configuration changed during verification. Refresh and try again.')
      }
    }
    return result
  } catch (error) {
    let conflict = false
    for (const { path, before, after } of written.toReversed()) {
      try {
        const restored = await replaceConfig(path, after, before)
        conflict ||= !restored
      } catch {
        conflict = true
      }
    }
    if (conflict) {
      throw new Error(
        'Codex configuration changed during rollback. Refresh to check its current state.'
      )
    }
    throw error
  }
}
