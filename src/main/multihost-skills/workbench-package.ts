import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, parse, relative, sep } from 'node:path'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import { validateSkillPackagePath } from '../../shared/skills/packages/skill-package-manifest'
import type {
  WorkbenchFile,
  WorkbenchPackage
} from '../../shared/multihost-skills/workbench-contract'
import { limits } from './workbench-limits'

import type { PackageLayout } from './workbench-layout'

export function validateName(name: string): void {
  validateSkillPackagePath(name)
  if (name.includes('/') || name.startsWith('.')) {
    throw new Error('Invalid skill name')
  }
}

export function validateFilePath(path: string): void {
  validateSkillPackagePath(path)
  if (path.split('/').some((segment) => /^\.git$/i.test(segment))) {
    throw new Error('Unexpected .git directory')
  }
}

export async function statIfPresent(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (errnoCodeOrUnknown(error) === 'ENOENT') {
      return null
    }
    throw error
  }
}

/** All entry points receive physical host paths. Never traverse a link in the managed directory chain. */
export async function directory(path: string, create = false): Promise<boolean> {
  let parent = parse(path).root
  for (const part of relative(parent, path).split(sep).filter(Boolean)) {
    parent = join(parent, part)
    if (create) {
      try {
        await mkdir(parent, { mode: 0o700 })
      } catch (error) {
        if (errnoCodeOrUnknown(error) !== 'EEXIST') {
          throw error
        }
      }
    }
    const stat = await statIfPresent(parent)
    if (!stat) {
      return false
    }
    if (!stat.isDirectory()) {
      throw new Error(`Expected a directory without symbolic links: ${parent}`)
    }
  }
  return true
}

export async function safeBytes(
  path: string,
  maximum: number
): Promise<{ bytes: Buffer; modified: number; mode: number; executable: boolean }> {
  const before = await lstat(path)
  if (
    !before.isFile() ||
    before.nlink !== 1 ||
    before.size > maximum ||
    relative(path, await realpath(path)) !== ''
  ) {
    throw new Error(`Unsafe or oversized file: ${path}`)
  }
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  )
  try {
    const opened = await handle.stat()
    if (
      !opened.isFile() ||
      opened.ino !== before.ino ||
      opened.dev !== before.dev ||
      opened.size !== before.size
    ) {
      throw new Error('File changed while opening')
    }
    const bytes = Buffer.alloc(opened.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) {
        throw new Error('File changed while reading')
      }
      offset += bytesRead
    }
    const after = await handle.stat()
    if (after.ctimeMs !== before.ctimeMs || relative(path, await realpath(path)) !== '') {
      throw new Error('File changed while reading')
    }
    return {
      bytes,
      modified: after.mtimeMs,
      mode: after.mode & 0o7777,
      executable: (after.mode & 0o111) !== 0
    }
  } finally {
    await handle.close()
  }
}

export async function readStateJson(path: string, limit: number): Promise<unknown> {
  return JSON.parse((await safeBytes(path, limit)).bytes.toString('utf8'))
}

export function encodeFile(path: string, bytes: Buffer, executable: boolean): WorkbenchFile {
  const text = bytes.toString('utf8')
  const binary = bytes.includes(0) || !Buffer.from(text).equals(bytes)
  return {
    path,
    executable,
    encoding: binary ? 'base64' : 'utf8',
    content: binary ? bytes.toString('base64') : text
  }
}

export function decodeFile(file: WorkbenchFile): Buffer {
  const bytes = Buffer.from(file.content, file.encoding)
  if (bytes.toString(file.encoding) !== file.content) {
    throw new Error('Invalid file encoding')
  }
  return bytes
}

export function packageVersion(files: WorkbenchFile[]): string {
  const digest = createHash('sha256')
  for (const file of files.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    const sha = createHash('sha256').update(decodeFile(file)).digest('hex')
    digest.update(JSON.stringify([file.path, file.executable, sha]))
  }
  return digest.digest('hex')
}

export async function readPackage(
  path: string,
  name: string,
  layout?: PackageLayout,
  executablePaths?: ReadonlySet<string>,
  inferShebangExecutables = false
): Promise<WorkbenchPackage & { updatedAt: number | null }> {
  if (!(await directory(path))) {
    return { name, version: null, files: [], updatedAt: null }
  }
  if (!(await statIfPresent(join(path, 'SKILL.md')))) {
    throw new Error('Package needs SKILL.md')
  }
  const files: WorkbenchFile[] = []
  let total = 0
  let entries = 0
  let updatedAt = 0
  const seen = new Set<string>()
  async function walk(folder: string): Promise<void> {
    if (relative(folder, await realpath(folder)) !== '') {
      throw new Error('Unsafe directory link')
    }
    const before = await lstat(folder)
    layout?.push({
      path: relative(path, folder).split(sep).join('/'),
      directory: true,
      mode: before.mode & 0o7777
    })
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      if (++entries > limits.maximumEntries) {
        throw new Error('Skill package entry limit')
      }
      const absolute = join(folder, entry.name)
      const key = relative(path, absolute).split(sep).join('/')
      validateFilePath(key)
      const folded = key.toLowerCase()
      if (seen.has(folded)) {
        throw new Error('Skill package case collision')
      }
      seen.add(folded)
      if (entry.isDirectory()) {
        await walk(absolute)
        continue
      }
      if (files.length >= limits.maximumFiles) {
        throw new Error(`Skill package exceeds ${limits.maximumFiles} files`)
      }
      if (!entry.isFile()) {
        throw new Error(`Unsupported skill entry: ${key}`)
      }
      const {
        bytes,
        modified,
        mode,
        executable: nativeExecutable
      } = await safeBytes(
        absolute,
        Math.min(limits.maximumSingleFileBytes, limits.maximumTotalBytes - total)
      )
      const executable =
        executablePaths?.has(key.toLowerCase()) ??
        (inferShebangExecutables
          ? bytes.subarray(0, 2).equals(Buffer.from('#!'))
          : nativeExecutable)
      const logicalMode =
        process.platform === 'win32' ? (mode & ~0o111) | (executable ? 0o100 : 0) : mode
      layout?.push({ path: key, directory: false, mode: logicalMode })
      total += bytes.length
      updatedAt = Math.max(modified, updatedAt)
      files.push(encodeFile(key, bytes, executable))
    }
    const after = await lstat(folder)
    if (before.ino !== after.ino || before.dev !== after.dev || before.ctimeMs !== after.ctimeMs) {
      throw new Error('Skill directory changed while reading')
    }
  }
  await walk(path)
  if (!files.some((f) => f.path === 'SKILL.md')) {
    throw new Error('Package needs SKILL.md')
  }
  return { name, files, version: packageVersion(files), updatedAt }
}

export async function materialize(folder: string, files: WorkbenchFile[]) {
  if (!files.some((file) => file.path === 'SKILL.md') || files.length > limits.maximumFiles) {
    throw new Error('Invalid package manifest')
  }
  let total = 0
  const names = new Map<string, string>()
  for (const file of files) {
    validateFilePath(file.path)
    let full = ''
    for (const segment of file.path.split('/')) {
      full = full ? `${full}/${segment}` : segment
      const folded = full.toLowerCase()
      if (names.has(folded) && names.get(folded) !== full) {
        throw new Error('Skill package case collision')
      }
      names.set(folded, full)
    }
    const bytes = decodeFile(file)
    total += bytes.length
    if (
      bytes.length > limits.maximumSingleFileBytes ||
      total > limits.maximumTotalBytes ||
      names.size > limits.maximumEntries
    ) {
      throw new Error('Skill package exceeds size limits')
    }
    const target = join(folder, file.path)
    await mkdir(dirname(target), { recursive: true, mode: 0o700 })
    await writeFile(target, bytes, { flag: 'wx', mode: file.executable ? 0o700 : 0o600 })
  }
  return names
}
