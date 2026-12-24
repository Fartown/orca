import { randomUUID } from 'node:crypto'
import { mkdir, readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type {
  WorkbenchPackage,
  WorkbenchSnapshot
} from '../../shared/multihost-skills/workbench-contract'
import {
  writeSkillStateFile,
  skillInstallStateKey
} from '../skills/transaction-state/skill-install-provenance'
import {
  directory,
  materialize,
  readPackage,
  readStateJson,
  statIfPresent,
  validateName
} from './workbench-package'
import { layoutDigest, parseLayout, type PackageLayout } from './workbench-layout'
import type { Roots } from './workbench-inventory'

export type SnapshotKind = 'absent' | 'copy' | 'link'
const metadata = lazyZodSchema(() =>
  z.strictObject({
    id: z.uuid(),
    name: z.string(),
    createdAt: z.number(),
    operation: z.enum(['apply', 'normalize', 'rollback']),
    agent: z.string().optional(),
    version: z.string().nullable(),
    layoutDigest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    kind: z.enum(['absent', 'copy', 'link'])
  })
)
export function stateRoot(roots: Roots) {
  return join(roots.state, 'workbench', skillInstallStateKey(roots.root))
}
function archive(roots: Roots, name: string) {
  return join(stateRoot(roots), 'history', skillInstallStateKey(join(roots.root, name)))
}
async function metadataAt(roots: Roots, name: string, id: string) {
  const path = join(archive(roots, name), z.uuid().parse(id))
  if (!(await directory(path))) {
    throw new Error('Snapshot not found')
  }
  const record = metadata.parse(await readStateJson(join(path, 'record.json'), 4096))
  if (record.name !== name || record.id !== id) {
    throw new Error('Snapshot identity mismatch')
  }
  return record
}
export async function missingHistoryNames(roots: Roots, present: string[], warnings: string[]) {
  const folder = join(stateRoot(roots), 'history')
  const names: string[] = []
  if (!(await directory(folder))) {
    return names
  }
  const visible = new Set(present.map((name) => basename(archive(roots, name))))
  for (const skill of await readdir(folder, { withFileTypes: true })) {
    if (!skill.isDirectory() || !/^[a-f0-9]{64}$/.test(skill.name) || visible.has(skill.name)) {
      continue
    }
    const skillDir = join(folder, skill.name)
    for (const snapshot of await readdir(skillDir, { withFileTypes: true })) {
      if (!snapshot.isDirectory() || !z.uuid().safeParse(snapshot.name).success) {
        continue
      }
      const path = join(skillDir, snapshot.name, 'record.json')
      try {
        if (!(await statIfPresent(path))) {
          continue
        }
        const record = metadata.parse(await readStateJson(path, 4096))
        validateName(record.name)
        if (archive(roots, record.name) !== skillDir || record.id !== snapshot.name) {
          throw new Error('Snapshot identity mismatch')
        }
        names.push(record.name)
        break
      } catch (error) {
        warnings.push(String(error))
      }
    }
  }
  return names.sort()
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
  const layout = record.layoutDigest
    ? parseLayout(
        await readStateJson(join(archive(roots, name), id, 'layout.json'), 16 * 1024 * 1024),
        record.layoutDigest
      )
    : undefined
  const executables =
    process.platform === 'win32' && layout
      ? new Set(
          layout
            .filter((entry) => !entry.directory && entry.mode & 0o111)
            .map((entry) => entry.path.toLowerCase())
        )
      : undefined
  const prior =
    record.version === null
      ? { name, version: null, files: [] }
      : await readPackage(join(archive(roots, name), id, 'package'), name, undefined, executables)
  if (prior.version !== record.version) {
    throw new Error('Snapshot contents changed')
  }
  return { record, prior, layout }
}

export async function snapshot(
  roots: Roots,
  before: WorkbenchPackage,
  kind: SnapshotKind,
  operation: WorkbenchSnapshot['operation'],
  layout: PackageLayout,
  agent?: string
) {
  const id = randomUUID()
  const folder = join(archive(roots, before.name), id)
  await directory(folder, true)
  if (before.version !== null) {
    const content = join(folder, 'package')
    await mkdir(content, { mode: 0o700 })
    await materialize(content, before.files)
    await writeSkillStateFile(join(folder, 'layout.json'), layout)
  }
  await writeSkillStateFile(join(folder, 'record.json'), {
    id,
    name: before.name,
    createdAt: Date.now(),
    operation,
    agent,
    version: before.version,
    layoutDigest: before.version === null ? undefined : layoutDigest(layout),
    kind
  })
}
