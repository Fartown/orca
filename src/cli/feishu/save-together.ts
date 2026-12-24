import { constants, type Stats } from 'node:fs'
import { copyFile, lstat, mkdir, mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { errorMessage } from '../../shared/errors/error-message'
import { renameFileWithWindowsRetryAsync } from '../../shared/file-write/windows-retry-file-operations'
import { RuntimeClientError } from '../runtime/connection/types'

const ANOTHER_FOLDER = 'choose another folder with --out <folder>.'

/** What is at a path that is about to be written; refuses to touch what no earlier pull can have saved. */
export async function findReplaced(
  path: string,
  kind: 'file' | 'folder',
  overwrite: boolean
): Promise<Stats | null> {
  const there = await lstat(path).catch((error: unknown) => {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  })
  if (there && !overwrite) {
    throw new RuntimeClientError(
      'file_exists',
      `${path} is already there. Add --overwrite to replace what an earlier pull saved, or ${ANOTHER_FOLDER}`
    )
  }
  // A link leads to what somebody keeps elsewhere.
  if (there && !(kind === 'file' ? there.isFile() : there.isDirectory())) {
    throw new RuntimeClientError(
      'file_exists',
      `${path} is not a ${kind} that an earlier pull saved. Move it away, or ${ANOTHER_FOLDER}`
    )
  }
  return there
}

/** Saves files that belong together: all of them, or none, and then what was there is as it was. */
export async function saveTogether(
  into: string,
  files: readonly { path: string; content: string | Buffer }[],
  overwrite: boolean
): Promise<void> {
  await mkdir(into, { recursive: true })
  const staged = await mkdtemp(join(into, '.orca-feishu-'))
  const undo: (() => Promise<unknown>)[] = []
  try {
    const steps: { path: string; fresh: string; old: string | null }[] = []
    for (const [index, { path, content }] of files.entries()) {
      const there = await findReplaced(path, 'file', overwrite)
      const fresh = join(staged, `${index}.new`)
      const old = there && join(staged, `${index}.old`)
      await writeFile(fresh, content, there ? { mode: there.mode & 0o777 } : {})
      if (old) {
        await copyFile(path, old)
      }
      steps.push({ path, fresh, old })
    }
    for (const folder of new Set(files.map(({ path }) => dirname(path)))) {
      if (folder !== into && !(await findReplaced(folder, 'folder', overwrite))) {
        await mkdir(folder)
        undo.push(() => rmdir(folder))
      }
    }
    for (const { path, fresh, old } of steps) {
      if (old) {
        await renameFileWithWindowsRetryAsync(fresh, path)
        undo.push(() => renameFileWithWindowsRetryAsync(old, path))
      } else {
        await copyFile(fresh, path, constants.COPYFILE_EXCL)
        undo.push(() => rm(path))
      }
    }
  } catch (error) {
    let isAsBefore = true
    for (const step of undo.toReversed()) {
      await step().catch(() => {
        isAsBefore = false
      })
    }
    if (!isAsBefore) {
      throw new RuntimeClientError(
        'save_failed',
        `${errorMessage(error)}. What was there before is in ${staged}.`
      )
    }
    await rm(staged, { recursive: true, force: true })
    throw error
  }
  await rm(staged, { recursive: true, force: true })
}
