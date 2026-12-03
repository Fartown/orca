import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import type { WorkbenchFile } from '../../shared/multihost-skills/workbench-contract'

export type ReviewedSkill = {
  name: string
  files: WorkbenchFile[]
  links: { path: string; target: string | null; reviewedPath?: string }[]
}

export function git(
  cwd: string,
  args: string[],
  index?: string,
  stdin?: string,
  environment?: NodeJS.ProcessEnv
) {
  return gitExecFileAsync(args, {
    cwd,
    hostGit: true,
    env: {
      ...process.env,
      ...environment,
      GIT_LITERAL_PATHSPECS:
        args[0] === 'check-ignore' ? '0' : environment ? process.env.GIT_LITERAL_PATHSPECS : '1',
      ...(index ? { GIT_INDEX_FILE: index } : {})
    },
    stdin
  }).then(({ stdout }) => stdout)
}

export async function optionalGit(cwd: string, args: string[], index?: string, stdin?: string) {
  try {
    return await git(cwd, args, index, stdin)
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 1) {
      return ''
    }
    throw error
  }
}

export async function ignoredWorkbenchPaths(cwd: string, files: readonly string[], index?: string) {
  if (!files.length) {
    return new Set<string>()
  }
  const pathsInput = `${files.map((file) => `./${file}`).join('\0')}\0`
  const output = await optionalGit(cwd, ['check-ignore', '-z', '--stdin'], index, pathsInput)
  return new Set(
    output
      .split('\0')
      .filter(Boolean)
      .map((file) => file.replace(/^\.\//, ''))
  )
}

function isSelected(file: string, roots: readonly string[], links: ReadonlySet<string>): boolean {
  return links.has(file) || roots.some((root) => file === root || file.startsWith(`${root}/`))
}

function linksToSelectedPackage(file: string, target: string, root: string): boolean {
  return (
    !path.win32.isAbsolute(target) &&
    !path.posix.isAbsolute(target) &&
    target === path.posix.relative(path.posix.dirname(file), root)
  )
}

export async function stageReviewedPackages(
  cwd: string,
  prefix: string,
  dir: string,
  index: string,
  head: string,
  packages: ReviewedSkill[]
) {
  const roots = packages.map((pkg) => `${prefix}.agents/skills/${pkg.name}`)
  const links = new Set<string>()
  const indexLinkRemovals = new Map<string, string>()
  const records: string[] = []
  const blob = path.join(dir, 'blob')
  const candidates = packages.flatMap((pkg, i) => [
    ...pkg.files.map((file) => `${roots[i]}/${file.path}`),
    ...pkg.links.filter((link) => link.target !== null).map((link) => prefix + link.path)
  ])
  await git(cwd, ['read-tree', head], index)
  const [headIgnored, indexIgnored] = await Promise.all([
    ignoredWorkbenchPaths(cwd, candidates, index),
    ignoredWorkbenchPaths(cwd, candidates)
  ])
  const ignored = (file: string) => headIgnored.has(file) && indexIgnored.has(file)
  const addBlob = async (file: string, bytes: Buffer, mode: string) => {
    await writeFile(blob, bytes, { mode: 0o600 })
    const oid = (
      await git(cwd, [
        'hash-object',
        '-w',
        mode === '120000' ? '--no-filters' : `--path=${file}`,
        '--',
        blob
      ])
    ).trim()
    records.push(`${mode} ${oid}\t${file}`)
  }
  await git(cwd, ['rm', '--cached', '-rq', '--ignore-unmatch', '--', ...roots], index)
  for (const [i, pkg] of packages.entries()) {
    const root = roots[i]
    for (const file of pkg.files) {
      const filePath = `${root}/${file.path}`
      if (ignored(filePath)) {
        continue
      }
      await addBlob(
        filePath,
        Buffer.from(file.content, file.encoding),
        file.executable ? '100755' : '100644'
      )
    }
    for (const link of pkg.links) {
      const file = prefix + link.path
      if (link.reviewedPath !== undefined && link.reviewedPath !== file) {
        throw new Error('The reviewed skill link path changed. Reopen the commit dialog.')
      }
      if (link.target !== null) {
        const target = path.sep === '\\' ? link.target.replaceAll('\\', '/') : link.target
        if (!linksToSelectedPackage(file, target, root)) {
          throw new Error('Invalid skill link target')
        }
        if (ignored(file)) {
          if (link.reviewedPath) {
            throw new Error('The reviewed skill link is now ignored. Reopen the commit dialog.')
          }
          continue
        }
        links.add(file)
        await addBlob(file, Buffer.from(target), '120000')
      } else {
        const entry = await git(cwd, ['ls-tree', '-z', head, '--', file])
        if (!entry) {
          const staged = await git(cwd, ['ls-files', '--stage', '-z', '--', file])
          if (staged.startsWith('120000 ') && staged.endsWith(` 0\t${file}\0`)) {
            const oid = staged.split(' ')[1]
            if (linksToSelectedPackage(file, await git(cwd, ['cat-file', 'blob', oid]), root)) {
              links.add(file)
              indexLinkRemovals.set(file, staged)
            }
          }
        } else if (entry.startsWith('120000 blob ') && entry.endsWith(`\t${file}\0`)) {
          const oldTarget = await git(cwd, ['cat-file', 'blob', `${head}:${file}`])
          if (linksToSelectedPackage(file, oldTarget, root)) {
            links.add(file)
          }
        }
        if (!links.has(file)) {
          if (link.reviewedPath) {
            throw new Error('The reviewed link is no longer tracked. Reopen the commit dialog.')
          }
          continue
        }
        await git(cwd, ['update-index', '--force-remove', '--', file], index)
      }
    }
  }
  if (records.length) {
    await git(cwd, ['update-index', '-z', '--index-info'], index, `${records.join('\0')}\0`)
  }
  const changed = (
    await git(cwd, ['diff', '--cached', '--no-renames', '--name-only', '-z', head], index)
  )
    .split('\0')
    .filter(Boolean)
  if (!changed.length) {
    throw new Error('No selected skill changes to commit')
  }
  if (changed.some((file) => !isSelected(file, roots, links))) {
    throw new Error('Commit would change a path outside the selected skills')
  }
  return {
    tree: (await git(cwd, ['write-tree'], index)).trim(),
    paths: [...roots, ...links],
    roots,
    indexLinkRemovals
  }
}
