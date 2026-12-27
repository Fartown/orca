import { limits } from './workbench-limits'
import { lstat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { WorkbenchFile } from '../../shared/multihost-skills/workbench-contract'
import { errnoCodeOrUnknown } from '../../shared/errors/errno-code'
import {
  readSkillInstallReceipt,
  skillInstallStateKey,
  writeSkillStateFile
} from '../skills/transaction-state/skill-install-provenance'
import { directory, readPackage, safeBytes, statIfPresent } from './workbench-package'
import type { PackageLayout } from './workbench-layout'

function modesPath(state: string, target: string) {
  return join(state, 'workbench-modes', `${skillInstallStateKey(target)}.json`)
}

async function directoryId(path: string) {
  try {
    const stat = await lstat(path, { bigint: true })
    return stat.isDirectory() ? [stat.dev, stat.ino, stat.birthtimeNs].join(':') : null
  } catch (error) {
    if (errnoCodeOrUnknown(error) === 'ENOENT') {
      return null
    }
    throw error
  }
}

async function modeRecords(path: string) {
  if (!(await directory(dirname(path))) || !(await statIfPresent(path))) {
    return []
  }
  const { bytes } = await safeBytes(path, 16 * 1024 * 1024)
  return z
    .array(
      z.strictObject({
        directoryId: z.string(),
        paths: z.array(z.string().max(1024)).max(limits.maximumFiles)
      })
    )
    .max(2)
    .parse(JSON.parse(bytes.toString('utf8')))
}

export async function stageWindowsModes(
  state: string,
  target: string,
  stage: string,
  files: WorkbenchFile[]
) {
  if (process.platform !== 'win32') {
    return
  }
  const path = modesPath(state, target)
  const id = await directoryId(stage)
  if (!id) {
    throw new Error('Staged skill directory is unavailable')
  }
  const current = await directoryId(target)
  const records = await modeRecords(path)
  // Both directory identities remain readable whichever rename is recovered after a crash.
  const prior = records.filter((record) => record.directoryId === current)
  await directory(dirname(path), true)
  await writeSkillStateFile(path, [
    ...prior,
    { directoryId: id, paths: files.filter((file) => file.executable).map((file) => file.path) }
  ])
}

export async function readHostPackage(
  state: string,
  path: string,
  name: string,
  layout?: PackageLayout,
  target = path
) {
  let paths: Set<string> | undefined
  if (process.platform === 'win32') {
    const id = await directoryId(path)
    if (id) {
      const records = await modeRecords(modesPath(state, target))
      const record = records.find((item) => item.directoryId === id)
      const executables =
        record?.paths ??
        (await readSkillInstallReceipt(state, target))?.fileModes
          ?.filter((file) => file.executable)
          .map((file) => file.path)
      if (executables) {
        paths = new Set(executables.map((file) => file.toLowerCase()))
      }
    }
  }
  return readPackage(path, name, layout, paths, process.platform === 'win32')
}
