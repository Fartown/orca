import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse, type TomlTable, type TomlValue } from 'smol-toml'
import { z } from 'zod'
import { errnoCodeOrUnknown } from '#shared/errors/errno-code'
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

type Edit = { path: string; before: string | null; after: string }
const permissions = { mode: 0o600 }
const maxConfigBytes = 8 * 1024 * 1024

function table(value: TomlValue): value is TomlTable {
  return typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
}

// config/read always uses the pinned user home, even when a different cwd is supplied.
function validatePinnedSettings({ model, skills }: TomlTable) {
  z.string().optional().parse(model)
  if (skills === undefined) {
    return
  }
  if (!table(skills)) {
    throw new Error('Invalid Codex skills table')
  }
  const { bundled, config } = skills
  if (Array.isArray(bundled)) {
    z.array(z.boolean()).max(1).parse(bundled)
  } else if (bundled !== undefined) {
    if (!table(bundled)) {
      throw new Error('Invalid bundled skills table')
    }
    z.boolean().optional().parse(bundled.enabled)
  }
  const entry = z.object({
    path: z.string().optional(),
    name: z.string().optional(),
    enabled: z.boolean()
  })
  z.array(entry).optional().parse(config)
}

async function matchesSkill(value: TomlValue, path: string, configDir?: string) {
  if (value === path || !configDir || typeof value !== 'string') {
    return value === path
  }
  // A pinned CLI only reports one home. Resolve the other home's overrides on the same host.
  const candidate =
    value.startsWith('~/') || value.startsWith(`~${sep}`)
      ? join(homedir(), value.slice(2))
      : resolve(configDir, value)
  if (relative(candidate, path) === '') {
    return true
  }
  try {
    return relative(await realpath(candidate), path) === ''
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(errnoCodeOrUnknown(error))) {
      return false
    }
    throw error
  }
}

function hasSkillsHeader(contents: string) {
  return getTomlSections(contents).some(({ table }) =>
    isDeepStrictEqual(table?.segments, ['skills'])
  )
}

async function settingsExceptSkill(
  contents: string,
  path: string,
  pinned?: { dir: string; name: string | undefined },
  expected?: boolean
) {
  const config = parse(contents, { integersAsBigInt: 'asNeeded' })
  if (pinned) {
    validatePinnedSettings(config)
  }
  const skills = config.skills
  const indices: number[] = []
  let disabledByName = false
  if (table(skills) && Array.isArray(skills.config)) {
    const others: TomlValue[] = []
    for (const [index, item] of skills.config.entries()) {
      if (pinned?.name && table(item) && item.path === undefined && item.name === pinned.name) {
        disabledByName = item.enabled === false
      }
      if (!table(item) || !(await matchesSkill(item.path, path, pinned?.dir))) {
        others.push(item)
        continue
      }
      if (Object.keys(item).some((key) => key !== 'path' && key !== 'enabled')) {
        throw new Error('Unexpected fields in the Codex skill setting')
      }
      if (expected !== undefined && item.enabled !== expected) {
        throw new Error('Unexpected Codex skill state')
      }
      indices.push(index)
    }
    if (others.length) {
      skills.config = others
    } else {
      delete skills.config
    }
    // A pinned edit preserves an explicit [skills] header even after removing its last override.
    if (!Object.keys(skills).length && (!pinned || !hasSkillsHeader(contents))) {
      delete config.skills
    }
  }
  if ((expected === false || (expected && disabledByName)) && !indices.length) {
    throw new Error('Missing Codex skill override')
  }
  return { config, indices, disabledByName }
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

function stageSkillOverride(
  contents: string,
  indices: number[],
  path: string,
  override: boolean | undefined
) {
  // Leave comments in place and preserve unrelated settings byte-for-byte.
  const lines = contents.split('\n')
  if (indices.length) {
    const sections = getTomlSections(contents).filter(
      ({ table }) => table?.isArray && isDeepStrictEqual(table.segments, ['skills', 'config'])
    )
    for (const index of indices.toReversed()) {
      const section = sections[index]
      if (!section) {
        throw new Error('Cannot isolate the Codex skill setting')
      }
      lines.splice(section.start, section.body.split('\n').length, ...skillComments(section.body))
    }
  }
  const remaining = lines.join('\n')
  if (override === undefined) {
    return remaining
  }
  const eol = contents.includes('\r\n') ? '\r\n' : '\n'
  // TOML basic strings also require escaping DEL, which JSON leaves literal.
  const quotedPath = JSON.stringify(path).replaceAll('\u007f', '\\u007f')
  const block = ['[[skills.config]]', `path = ${quotedPath}`, `enabled = ${override}`, ''].join(eol)
  return remaining && !remaining.endsWith('\n') ? remaining + eol + block : remaining + block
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
  if (!(await statIfPresent(system))) {
    await mkdir(system, { mode: 0o700 })
  }
  return [...new Set([join(await realpath(system), 'config.toml'), selected])]
}

export async function prepareCodexSkillConfig(
  home: string,
  command: string,
  skillPath: string,
  enabled: boolean,
  skillName: string | undefined
): Promise<Edit[]> {
  const paths = await configPaths(home)
  const snapshots = await Promise.all(
    paths.map(async (path) => ({ path, before: await configContents(path) }))
  )
  const edits: Edit[] = []
  const scratch = await mkdtemp(join(tmpdir(), 'orca-codex-skill-'))
  try {
    const file = join(await realpath(scratch), 'config.toml')
    // The native writer has no expectedVersion. Stage its output, then publish by content.
    await runCodexProbe(command, scratch, async (rpc) => {
      const { codexHome } = z
        .object({ codexHome: z.string().refine(isAbsolute).optional() })
        .parse(rpc.initializeResult ?? {})
      const actual = codexHome === undefined ? file : join(await realpath(codexHome), 'config.toml')
      const redirected = relative(actual, file) !== ''
      if (redirected && !paths.some((path) => relative(path, actual) === '')) {
        throw new Error('Unexpected Codex home')
      }
      for (const { path, before } of snapshots) {
        const pinned = redirected ? { dir: dirname(path), name: skillName } : undefined
        const { config, indices, disabledByName } = await settingsExceptSkill(
          before ?? '',
          skillPath,
          pinned
        )
        let after: string | null
        if (redirected) {
          // Override a disabled name for this path only, leaving other copies unchanged.
          const override = enabled && !disabledByName ? undefined : enabled
          after = stageSkillOverride(before ?? '', indices, skillPath, override)
        } else {
          await writeFile(file, before ?? '', permissions)
          await rpc.request('skills/config/write', { path: skillPath, enabled })
          after = await configContents(file)
        }
        if (
          after === null ||
          !isDeepStrictEqual(
            config,
            (await settingsExceptSkill(after, skillPath, pinned, enabled)).config
          )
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
  // Every result must remain readable for verification and rollback before publishing either file.
  if (edits.some(({ after }) => Buffer.byteLength(after) > maxConfigBytes)) {
    throw new Error('Codex configuration would exceed the 8 MiB limit')
  }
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
