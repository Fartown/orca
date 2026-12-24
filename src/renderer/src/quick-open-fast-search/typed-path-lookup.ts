import { joinPath } from '@/lib/path'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { readRuntimeDirectory } from '@/runtime/files/reads/runtime-directory-read'
import { getRuntimeGitIgnoredPaths } from '@/runtime/source-control/git/runtime-git-status-client'
import type { DirEntry } from '../../../shared/file-listing/directory-entry'
import {
  buildExcludePathPrefixes,
  shouldExcludeQuickOpenRelPath,
  shouldIncludeQuickOpenPath
} from '../../../shared/quick-open/quick-open-filter'
import {
  isQuickOpenRemoteQueryTooLarge,
  lowerQuickOpenText
} from '../../../shared/quick-open/quick-open-path-search'
import { isQuickOpenAbsolutePath } from '../../../shared/quick-open/quick-open-query-target'

const MAX_FILES = 200
const MAX_NESTED_DIRECTORIES = 8

export type TypedPath = { directory: string; name: string }

export type TypedPathMatch = {
  files: string[]
  /** The file the query names in full. */
  exactPath: string | null
}

export const NO_TYPED_PATH_MATCH: TypedPathMatch = { files: [], exactPath: null }

/** Splits a workspace-relative path; null for keywords, absolute paths and anything that climbs out. */
export function parseTypedPath(query: string): TypedPath | null {
  const path = query
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(?:\.\/)+/, '')
  const slash = path.lastIndexOf('/')
  if (
    slash <= 0 ||
    path.includes('\0') ||
    isQuickOpenAbsolutePath(path) ||
    isQuickOpenRemoteQueryTooLarge(path)
  ) {
    return null
  }
  const directory = path.slice(0, slash)
  const name = path.slice(slash + 1)
  const climbs = [...directory.split('/'), name || 'x'].some(
    (segment) => segment === '' || segment === '.' || segment === '..'
  )
  return climbs || !shouldIncludeQuickOpenPath(directory) ? null : { directory, name }
}

/**
 * Reads only the typed directory (and the folders its last segment names), through the same host
 * call as the Explorer, so search ignore files and full scans never stand between a path and its file.
 */
export async function lookupTypedPath(
  context: RuntimeFileOperationArgs & { worktreeId: string; worktreePath: string },
  { directory, name }: TypedPath,
  options: { includeIgnored: boolean; followSymlinks: boolean; excludePaths?: string[] }
): Promise<TypedPathMatch> {
  const read = (relativePath: string): Promise<DirEntry[]> =>
    readRuntimeDirectory(context, joinPath(context.worktreePath, relativePath), {
      followSymlinks: options.followSymlinks
    }).catch(() => [])
  const excluded = buildExcludePathPrefixes(context.worktreePath, options.excludePaths)
  const listable = (path: string): boolean =>
    shouldIncludeQuickOpenPath(path) && !shouldExcludeQuickOpenRelPath(path, excluded)

  const typed = lowerQuickOpenText(name)
  const entries = (await read(directory)).filter(
    (entry) =>
      lowerQuickOpenText(entry.name).includes(typed) && listable(`${directory}/${entry.name}`)
  )
  const isTyped = (entry: DirEntry): boolean => lowerQuickOpenText(entry.name) === typed
  const isListedFile = (entry: DirEntry): boolean =>
    !entry.isDirectory && (!entry.isSymlink || options.followSymlinks || isTyped(entry))

  // A trailing slash names one folder; reading every child of it would be the scan this avoids.
  const nested = name
    ? entries
        .filter((entry) => entry.isDirectory && (!entry.isSymlink || options.followSymlinks))
        .sort((a, b) => Number(isTyped(b)) - Number(isTyped(a)))
        .slice(0, MAX_NESTED_DIRECTORIES)
    : []
  const nestedFiles = await Promise.all(
    nested.map(async ({ name: folder }) =>
      (await read(`${directory}/${folder}`))
        .filter((entry) => !entry.isDirectory && (!entry.isSymlink || options.followSymlinks))
        .map((entry) => `${directory}/${folder}/${entry.name}`)
        .filter(listable)
    )
  )
  const files = [
    ...entries.filter(isListedFile).map((entry) => `${directory}/${entry.name}`),
    ...nestedFiles.flat()
  ]
  const typedPath = `${directory}/${name}`
  const exactPath =
    files.find((path) => path === typedPath) ??
    files.find((path) => lowerQuickOpenText(path) === lowerQuickOpenText(typedPath)) ??
    null
  const shown = [...new Set([...(exactPath ? [exactPath] : []), ...files])].slice(0, MAX_FILES)
  if (options.includeIgnored || shown.length === 0) {
    return { files: shown, exactPath }
  }
  const ignored = new Set(await getRuntimeGitIgnoredPaths(context, shown))
  return {
    files: shown.filter((path) => !ignored.has(path)),
    exactPath: exactPath && ignored.has(exactPath) ? null : exactPath
  }
}
