import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readlink, rm, symlink } from 'node:fs/promises'
import { basename, dirname, join, relative } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type {
  WorkbenchFile,
  WorkbenchPackage,
  WorkbenchSnapshot
} from '../../shared/multihost-skills/workbench-contract'
import {
  writeSkillStateFile,
  skillInstallStateKey
} from '../skills/transaction-state/skill-install-provenance'
import { renameSkillPathWithWindowsRetry as move } from '../skills/filesystem/skill-windows-rename-retry'
import {
  directory,
  materialize,
  packageVersion,
  readPackage,
  safeBytes,
  statIfPresent,
  validateName
} from './workbench-package'
import { selectedAgent, relativeSkillLink, type Roots } from './workbench-inventory'

type Kind = 'absent' | 'copy' | 'link'
const metadata = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    createdAt: z.number(),
    operation: z.enum(['apply', 'normalize', 'rollback']),
    agent: z.string().optional(),
    version: z.string().nullable(),
    kind: z.enum(['absent', 'copy', 'link'])
  })
)
const journal = lazyZodSchema(() =>
  z.strictObject({
    name: z.string(),
    agent: z.string().optional(),
    stage: z.string().regex(/^\.orca-skill-[a-zA-Z0-9]{6}$/),
    replacement: z.enum(['copy', 'link', 'absent']),
    completed: z.boolean()
  })
)
function stateRoot(roots: Roots) {
  return join(roots.state, 'workbench', skillInstallStateKey(roots.root))
}
function archive(roots: Roots, name: string) {
  return join(stateRoot(roots), 'history', skillInstallStateKey(join(roots.root, name)))
}
function entryPath(roots: Roots, name: string, agent?: string) {
  return join(agent ? selectedAgent(roots, agent).root : roots.root, name)
}
async function json(path: string, limit: number): Promise<unknown> {
  return JSON.parse((await safeBytes(path, limit)).bytes.toString('utf8'))
}
async function metadataAt(roots: Roots, name: string, id: string) {
  const path = join(archive(roots, name), z.uuid().parse(id))
  if (!(await directory(path))) {
    throw new Error('Snapshot not found')
  }
  const record = metadata.parse(await json(join(path, 'record.json'), 4096))
  if (record.name !== name || record.id !== id) {
    throw new Error('Snapshot identity mismatch')
  }
  return record
}
export async function history(roots: Roots, name: string) {
  const folder = archive(roots, name)
  if (!(await directory(folder))) {
    return { snapshots: [] }
  }
  const snapshots: WorkbenchSnapshot[] = []
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (
      entry.isDirectory() &&
      z.uuid().safeParse(entry.name).success &&
      (await statIfPresent(join(folder, entry.name, 'record.json')))
    ) {
      snapshots.push(await metadataAt(roots, name, entry.name))
    }
  }
  return { snapshots: snapshots.sort((a, b) => b.createdAt - a.createdAt) }
}
export async function snapshotPackage(roots: Roots, name: string, id: string) {
  const record = await metadataAt(roots, name, id)
  const prior =
    record.version === null
      ? { name, version: null, files: [] }
      : await readPackage(join(archive(roots, name), id, 'package'), name)
  if (prior.version !== record.version) {
    throw new Error('Snapshot contents changed')
  }
  return { record, prior }
}

async function snapshot(
  roots: Roots,
  before: WorkbenchPackage,
  kind: Kind,
  operation: WorkbenchSnapshot['operation'],
  agent?: string
) {
  const id = randomUUID()
  const folder = join(archive(roots, before.name), id)
  await directory(folder, true)
  if (before.version !== null) {
    const content = join(folder, 'package')
    await mkdir(content, { mode: 0o700 })
    await materialize(content, before.files)
  }
  await writeSkillStateFile(join(folder, 'record.json'), {
    id,
    name: before.name,
    createdAt: Date.now(),
    operation,
    agent,
    version: before.version,
    kind
  })
}

export async function pending(roots: Roots) {
  const root = stateRoot(roots)
  return (await directory(root)) && Boolean(await statIfPresent(join(root, 'pending.json')))
}

/** Recovery runs under the scope lock and derives every destination again from registered host roots. */
export async function recover(roots: Roots) {
  if (!(await pending(roots))) {
    return
  }
  const recordPath = join(stateRoot(roots), 'pending.json')
  const record = journal.parse(await json(recordPath, 4096))
  validateName(record.name)
  const target = entryPath(roots, record.name, record.agent)
  const stage = join(dirname(target), record.stage)
  await directory(dirname(target))
  if (await directory(stage)) {
    const old = join(stage, 'before')
    if (!record.completed && (await statIfPresent(old))) {
      if (!(await statIfPresent(target))) {
        await move(old, target)
      } else if (record.replacement === 'absent' || (await statIfPresent(join(stage, 'after')))) {
        throw new Error(`Skill recovery requires inspection of ${target} and ${old}`)
      }
    }
    await rm(stage, { recursive: true, force: true })
  }
  await rm(recordPath, { force: true })
}

export async function replace(
  roots: Roots,
  options: {
    before: WorkbenchPackage
    beforeKind: Kind
    after: WorkbenchFile[] | null | 'link'
    operation: WorkbenchSnapshot['operation']
    agent?: string
    verify: () => Promise<void>
  }
) {
  const { before, beforeKind, after, agent } = options
  const target = entryPath(roots, before.name, agent)
  await directory(dirname(target), true)
  await directory(stateRoot(roots), true)
  const stage = await mkdtemp(join(dirname(target), '.orca-skill-'))
  const fresh = join(stage, 'after')
  const old = join(stage, 'before')
  const recordPath = join(stateRoot(roots), 'pending.json')
  let journalWritten = false
  let moved = false
  let published = false
  try {
    if (after === 'link') {
      await symlink(relativeSkillLink(dirname(target), join(roots.root, before.name)), fresh, 'dir')
    } else if (after) {
      await mkdir(fresh, { mode: 0o700 })
      await materialize(fresh, after)
      // Validate platform mode semantics and the complete staged tree before displacing the original.
      if ((await readPackage(fresh, before.name)).version !== packageVersion(after)) {
        throw new Error('Staged package differs from its reviewed version')
      }
    }
    await options.verify()
    await snapshot(roots, before, beforeKind, options.operation, agent)
    await options.verify()
    const change = {
      name: before.name,
      agent,
      stage: basename(stage),
      replacement: after === 'link' ? 'link' : after === null ? 'absent' : 'copy',
      completed: false
    }
    await writeSkillStateFile(recordPath, change)
    journalWritten = true
    await directory(dirname(target))
    if (beforeKind !== 'absent') {
      await move(target, old)
      moved = true
      if (
        beforeKind === 'link' &&
        (await readlink(old)) !== relative(dirname(target), join(roots.root, before.name))
      ) {
        throw new Error('Agent link changed during replacement')
      }
      if (
        beforeKind === 'copy' &&
        (await readPackage(old, before.name)).version !== before.version
      ) {
        throw new Error('Skill changed during replacement')
      }
    }
    if (await statIfPresent(target)) {
      throw new Error('Target appeared during replacement')
    }
    if (after !== null) {
      await move(fresh, target)
    }
    published = true
    await writeSkillStateFile(recordPath, { ...change, completed: true })
    await recover(roots)
  } catch (error) {
    if (journalWritten && !published) {
      if (moved && !(await statIfPresent(target))) {
        await move(old, target)
      }
      await recover(roots)
    } else if (!journalWritten) {
      await rm(stage, { recursive: true, force: true })
    }
    throw error
  }
}
