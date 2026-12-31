import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse, type TomlTable, type TomlValue } from 'smol-toml'
import { z } from 'zod'
import { readHostCodexManagedHomeVerdict } from '../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import {
  getOrcaUserDataPath,
  getSystemCodexHomePath,
  resolveOrcaManagedCodexHomePath
} from '../codex/configuration/homes/codex-home-paths'
import { parseTomlStringValue } from '../codex/configuration/toml/config-toml-line-scan'
import { getTomlSections } from '../codex/configuration/toml/config-toml-runtime-owned-sections'
import {
  createAgentConfig,
  readAgentConfigText,
  removeAgentConfigIfUnchanged,
  writeAgentConfigIfUnchanged
} from '../mcp-servers/agent-configs/agent-config-file-write'
import { newHeldPathOf } from '../mcp-servers/agent-configs/agent-config-held-recovery'
import { directory, safeBytes, statIfPresent } from './workbench-package'
import { runCodexProbe } from './workbench-agent-probe'

type Snapshot = { path: string; before: string | null }
type Edit = Snapshot & { after: string }
const permissions = { mode: 0o600 }
const maxConfigBytes = 8 * 1024 * 1024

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

async function matchesSkill(value: TomlValue, path: string, configDir: string) {
  if (typeof value !== 'string') {
    return false
  }
  try {
    const candidate =
      value.startsWith('~/') || value.startsWith(`~${sep}`)
        ? join(homedir(), value.slice(2))
        : resolve(configDir, value)
    return relative(candidate, path) === '' || relative(await realpath(candidate), path) === ''
  } catch {
    // Unrelated overrides may point to inaccessible or broken paths.
    return false
  }
}

function skillComments(body: string) {
  const comments: string[] = []
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '"' || body[i] === "'") {
      const value = parseTomlStringValue(body, i)
      if (!value) {
        throw new Error('Cannot isolate comments in the Codex skill setting')
      }
      i = value.end - 1
    } else if (body[i] === '#') {
      const line = body.lastIndexOf('\n', i - 1) + 1
      const start = body.slice(line, i).trim() ? i : line
      const end = body.indexOf('\n', i)
      comments.push(body.slice(start, end === -1 ? body.length : end))
      if (end === -1) {
        break
      }
      i = end
    }
  }
  return comments
}

async function preparePinnedEdit(
  { path, before }: Snapshot,
  skillPath: string,
  enabled: boolean
): Promise<Edit> {
  const contents = before ?? ''
  const config = parse(contents, { integersAsBigInt: 'asNeeded' })
  const skills = config.skills
  const lines = contents.split('\n')
  if (table(skills) && Array.isArray(skills.config)) {
    const sections = getTomlSections(contents)
    const entries = sections.filter(
      ({ table }) => table?.isArray && isDeepStrictEqual(table.segments, ['skills', 'config'])
    )
    for (let i = skills.config.length - 1; i >= 0; i--) {
      const item = skills.config[i]
      if (!table(item) || !(await matchesSkill(item.path, skillPath, dirname(path)))) {
        continue
      }
      const section = entries[i]
      if (!section || Object.keys(item).some((key) => key !== 'path' && key !== 'enabled')) {
        throw new Error('Cannot isolate the Codex skill setting')
      }
      lines.splice(section.start, section.body.split('\n').length, ...skillComments(section.body))
      skills.config.splice(i, 1)
    }
    if (!skills.config.length && entries.length) {
      delete skills.config
      // Only an implicit parent disappears with its last array entry.
      if (
        !Object.keys(skills).length &&
        !sections.some(({ table }) => isDeepStrictEqual(table?.segments, ['skills']))
      ) {
        delete config.skills
      }
    }
  }
  let after = lines.join('\n')
  if (!isDeepStrictEqual(config, parse(after, { integersAsBigInt: 'asNeeded' }))) {
    throw new Error('Codex changed unrelated settings')
  }
  if (!enabled) {
    const eol = contents.includes('\r\n') ? '\r\n' : '\n'
    // TOML basic strings also require escaping DEL, which JSON leaves literal.
    const quotedPath = JSON.stringify(skillPath).replaceAll('\u007f', '\\u007f')
    const block = ['[[skills.config]]', `path = ${quotedPath}`, 'enabled = false', ''].join(eol)
    after += after && !after.endsWith('\n') ? eol + block : block
    parse(after, { integersAsBigInt: 'asNeeded' })
  }
  if (Buffer.byteLength(after) > maxConfigBytes) {
    throw new Error('Codex configuration would exceed the 8 MiB limit')
  }
  return { path, before, after }
}

async function configContents(path: string) {
  if (!(await statIfPresent(path))) {
    return null
  }
  const { bytes } = await safeBytes(path, maxConfigBytes)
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
  const systemHome = (await statIfPresent(system))
    ? await realpath(system)
    : join(await realpath(dirname(system)), basename(system))
  return [...new Set([join(systemHome, 'config.toml'), selected])]
}

export async function snapshotCodexSkillConfig(home: string) {
  const paths = await configPaths(home)
  // Defer read errors so a pinned dual-home launcher still gets its specific refusal.
  const files = await Promise.allSettled(
    paths.map(async (path) => ({ path, before: await configContents(path) }))
  )
  return { paths, files }
}

type ConfigSnapshot = Awaited<ReturnType<typeof snapshotCodexSkillConfig>>

export async function checkCodexSkillConfig({ files }: ConfigSnapshot) {
  for (const file of files) {
    if (file.status === 'rejected') {
      continue
    }
    const { path, before } = file.value
    if (!(await stillCurrent(path, before).catch(() => false))) {
      throw new Error('Codex configuration changed. Refresh and try again.')
    }
  }
}

export async function prepareCodexSkillConfig(
  { paths, files }: ConfigSnapshot,
  command: string,
  skillPath: string,
  enabled: boolean
): Promise<Edit[]> {
  const edits: Edit[] = []
  const scratch = await mkdtemp(join(tmpdir(), 'orca-codex-skill-'))
  try {
    const file = join(await realpath(scratch), 'config.toml')
    // The native writer has no expectedVersion. Stage its output, then publish by content.
    const blocked = await runCodexProbe(command, scratch, async (rpc) => {
      const { codexHome } = z
        .object({ codexHome: z.string().refine(isAbsolute).optional() })
        .parse(rpc.initializeResult ?? {})
      const actual = codexHome === undefined ? file : join(await realpath(codexHome), 'config.toml')
      const pinned = relative(actual, file) !== ''
      if (pinned) {
        if (!paths.some((path) => relative(path, actual) === '')) {
          throw new Error('Unexpected Codex home')
        }
        if (paths.length !== 1) {
          return true
        }
      }
      for (const snapshot of files) {
        if (snapshot.status === 'rejected') {
          throw snapshot.reason
        }
        if (pinned) {
          edits.push(await preparePinnedEdit(snapshot.value, skillPath, enabled))
          continue
        }
        const { path, before } = snapshot.value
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
      return false
    })
    if (blocked) {
      throw new Error(
        'The Codex startup script on this host uses a fixed configuration directory. Orca cannot update both configuration files, so nothing was changed. Update the script to respect the CODEX_HOME passed by Orca and try again.'
      )
    }
    return edits
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 3 })
  }
}

async function stillCurrent(path: string, contents: string | null) {
  if (!(await directory(dirname(path)))) {
    return contents === null
  }
  return (await configContents(path)) === contents
}

async function replaceConfig(path: string, expected: string | null, next: string | null) {
  if (expected === null && !(await directory(dirname(path)))) {
    await mkdir(dirname(path), { mode: 0o700 })
  }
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
