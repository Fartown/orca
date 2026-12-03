import { createHash } from 'node:crypto'
import { posix, relative, sep } from 'node:path'
import type { Roots } from './workbench-inventory'
import { ignoredWorkbenchPaths } from './workbench-git-selection'
import { gitExecFileAsync, gitExecFileAsyncBuffer } from '../git/command-runner/git-exec-file'
import type {
  WorkbenchFile,
  WorkbenchPackage,
  WorkbenchSkill
} from '../../shared/multihost-skills/workbench-contract'
import { encodeFile, packageVersion, validateFilePath } from './workbench-package'
import { SKILL_PACKAGE_OBSERVATION_LIMITS as limits } from '../skills/package-archive/skill-package-identity'

function linkObject(path: string, name: string, oid: string) {
  const link = posix.relative(posix.dirname(path), `.agents/skills/${name}`)
  const bytes = Buffer.from(link)
  return (
    createHash(oid.length === 64 ? 'sha256' : 'sha1')
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest('hex') === oid
  )
}

export async function workbenchGitStatus(roots: Roots, linkedPaths: ReadonlySet<string>) {
  const cwd = roots.base
  const options = { cwd, hostGit: true as const, maxBuffer: 4 * 1024 * 1024 }
  const prefix = (await gitExecFileAsync(['rev-parse', '--show-prefix'], options)).stdout.trimEnd()
  const canonical = '.agents/skills/'
  const agentRoots = new Set(roots.agents.map((a) => relative(cwd, a.root).split(sep).join('/')))
  const paths = ['--', canonical, ...agentRoots]
  const [ignored, tracked, changes, head] = await Promise.all([
    ignoredWorkbenchPaths(cwd, [...linkedPaths]),
    gitExecFileAsync(['ls-files', '--stage', '-z', ...paths], options),
    gitExecFileAsync(
      ['status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all'],
      options
    ),
    gitExecFileAsync(['ls-tree', '-rz', 'HEAD', ...paths], options).catch((error: unknown) => {
      if (String(error).includes('Not a valid object name HEAD')) {
        return { stdout: '' }
      }
      throw error
    })
  ])
  const trackedNames = new Set<string>()
  const priorLinks = new Set<string>()
  for (const records of [tracked.stdout, head.stdout]) {
    for (const record of records.split('\0')) {
      const tab = record.indexOf('\t')
      if (tab === -1) {
        continue
      }
      const file = record.slice(tab + 1)
      ignored.delete(file)
      const name = posix.basename(file)
      if (file.startsWith(canonical)) {
        trackedNames.add(file.slice(canonical.length).split('/')[0])
        continue
      }
      const fields = record.slice(0, tab).split(' ')
      const oid = fields[1] === 'blob' ? fields[2] : fields[1]
      if (
        fields[0] === '120000' &&
        agentRoots.has(posix.dirname(file)) &&
        linkObject(file, name, oid)
      ) {
        priorLinks.add(file)
      }
    }
  }
  const changedNames = new Set<string>()
  for (const line of changes.stdout.split('\0')) {
    const path = line.slice(3)
    if (!path.startsWith(prefix)) {
      continue
    }
    const file = path.slice(prefix.length)
    if (file.startsWith(canonical)) {
      changedNames.add(file.slice(canonical.length).split('/')[0])
    } else if (linkedPaths.has(file) || priorLinks.has(file)) {
      changedNames.add(posix.basename(file))
    }
  }
  return {
    prefix,
    priorLinks,
    ignored,
    status: (name: string): Pick<WorkbenchSkill, 'gitStatus' | 'dirtyWorktree'> => ({
      gitStatus: trackedNames.has(name)
        ? changedNames.has(name)
          ? 'modified'
          : 'tracked'
        : 'untracked',
      dirtyWorktree: Boolean(changes.stdout)
    })
  }
}

export async function readWorkbenchHead(cwd: string, name: string): Promise<WorkbenchPackage> {
  const options = { cwd, maxBuffer: 1024 * 1024 }
  const folder = `.agents/skills/${name}/`
  const { stdout } = await gitExecFileAsync(
    ['--literal-pathspecs', 'ls-tree', '-rlz', 'HEAD', '--', folder],
    options
  )
  const entries = stdout.split('\0').filter(Boolean)
  if (entries.length > limits.maximumFiles) {
    throw new Error('Skill package file limit')
  }
  const files: WorkbenchFile[] = []
  let total = 0
  for (const entry of entries) {
    const tab = entry.indexOf('\t')
    const [mode, type, oid, size] = entry.slice(0, tab).trim().split(/\s+/)
    const path = entry.slice(tab + 1)
    if (
      !path.startsWith(folder) ||
      (mode !== '100644' && mode !== '100755') ||
      type !== 'blob' ||
      !/^[0-9a-f]{40,64}$/.test(oid)
    ) {
      throw new Error('Unsupported Git skill entry')
    }
    const file = path.slice(folder.length)
    validateFilePath(file)
    const length = Number(size)
    total += length
    if (
      !Number.isSafeInteger(length) ||
      length > limits.maximumSingleFileBytes ||
      total > limits.maximumTotalBytes
    ) {
      throw new Error('Skill package size limit')
    }
    const blob = await gitExecFileAsyncBuffer(['cat-file', 'blob', oid], {
      cwd,
      maxBuffer: limits.maximumSingleFileBytes
    })
    files.push(encodeFile(file, blob.stdout, mode === '100755'))
  }
  return { name, files, version: files.length ? packageVersion(files) : null }
}
