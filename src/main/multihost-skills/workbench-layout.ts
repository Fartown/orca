import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import type { WorkbenchFile } from '../../shared/multihost-skills/workbench-contract'
import { limits } from './workbench-limits'
import { validateFilePath } from './workbench-package'

type LayoutEntry = { path: string; directory: boolean; mode: number }
export type PackageLayout = LayoutEntry[]

export function layoutDigest(layout: PackageLayout): string {
  return createHash('sha256')
    .update(
      JSON.stringify(layout.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)))
    )
    .digest('hex')
}

export function parseLayout(value: unknown, digest: string): PackageLayout {
  const layout = z
    .array(
      z.strictObject({
        path: z.string().max(1024),
        directory: z.boolean(),
        mode: z.number().int().min(0).max(0o7777)
      })
    )
    .max(limits.maximumEntries + 1)
    .parse(value)
  for (const entry of layout) {
    if (entry.path || !entry.directory) {
      validateFilePath(entry.path)
    }
  }
  if (layoutDigest(layout) !== digest) {
    throw new Error('Snapshot layout changed')
  }
  return layout
}

function restoredDirectoryPath(
  path: string,
  reviewedPaths: ReadonlyMap<string, string>,
  files: ReadonlyMap<string, WorkbenchFile>
) {
  let restored = ''
  for (const segment of path.split('/')) {
    const child = restored ? `${restored}/${segment}` : segment
    restored = reviewedPaths.get(child.toLowerCase()) ?? child
    if (files.has(restored)) {
      return null
    }
  }
  return restored
}

export async function restoreLayout(
  folder: string,
  files: WorkbenchFile[],
  layout: PackageLayout,
  reviewedPaths: ReadonlyMap<string, string>
) {
  const byPath = new Map(files.map((file) => [file.path, file]))
  const dirs: LayoutEntry[] = []
  for (const entry of layout) {
    if (entry.directory) {
      const path = restoredDirectoryPath(entry.path, reviewedPaths, byPath)
      if (path !== null) {
        await mkdir(join(folder, path), { recursive: true, mode: 0o700 })
        dirs.push({ ...entry, path })
      }
      continue
    }
    const path = reviewedPaths.get(entry.path.toLowerCase())
    const file = path === undefined ? undefined : byPath.get(path)
    if (file && process.platform !== 'win32') {
      if (entry.mode & 0o7000) {
        throw new Error('Cannot safely replace a skill file with special POSIX permission bits')
      }
      const mode = file.executable
        ? entry.mode & 0o111
          ? entry.mode
          : entry.mode | 0o100
        : entry.mode & ~0o111
      await chmod(join(folder, file.path), mode)
    }
  }
  if (process.platform !== 'win32') {
    // Apply parent permissions last so read-only directories can be populated.
    for (const entry of dirs.sort((a, b) => b.path.length - a.path.length)) {
      await chmod(join(folder, entry.path), entry.mode)
    }
  }
}

export async function removeStage(stage: string): Promise<void> {
  const remove = () => rm(stage, { recursive: true, force: true })
  try {
    await remove()
  } catch (error) {
    // Bun reports ENOTEMPTY where Node reports EACCES.
    const readOnly = ['EACCES', 'ENOTEMPTY'].includes(errnoCodeOrUnknown(error))
    if (process.platform === 'win32' || !readOnly) {
      throw error
    }
    // A displaced package can contain read-only directories. Only relax directories inside the private stage.
    async function allowRemoval(path: string): Promise<void> {
      if (!(await lstat(path)).isDirectory()) {
        return
      }
      await chmod(path, 0o700)
      for (const entry of await readdir(path, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          await allowRemoval(join(path, entry.name))
        }
      }
    }
    await allowRemoval(stage)
    await remove()
  }
}
