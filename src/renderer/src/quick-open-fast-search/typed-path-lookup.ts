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
  lowerQuickOpenText,
  QUICK_OPEN_RESULT_LIMIT
} from '../../../shared/quick-open/quick-open-path-search'
import { isQuickOpenAbsolutePath } from '../../../shared/quick-open/quick-open-query-target'

const MAX_FILES = QUICK_OPEN_RESULT_LIMIT
const MAX_NESTED_DIRECTORIES = 8

export type TypedPath = { directory: string; name: string }

export type TypedPathMatch = {
  files: string[]
  /** The file the query names in full. */
  exactPath: string | null
  truncated: boolean
}

export const NO_TYPED_PATH_MATCH: TypedPathMatch = { files: [], exactPath: null, truncated: false }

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

/** What an earlier lookup already answers while the next keystroke's lookup runs. */
export function narrowTypedPathMatch(
  previous: { typed: TypedPath; match: TypedPathMatch },
  { directory, name }: TypedPath
): TypedPathMatch {
  if (previous.typed.directory !== directory) {
    return NO_TYPED_PATH_MATCH
  }
  const typed = lowerQuickOpenText(name)
  const files = previous.match.files.filter((path) =>
    lowerQuickOpenText(path.split('/')[directory.split('/').length] ?? '').includes(typed)
  )
  return { ...NO_TYPED_PATH_MATCH, files }
}

/**
 * Reads only the typed directory (and the folders its last segment names), through the same host
 * call as the Explorer, so search ignore files and full scans never stand between a path and its file.
 */
export async function lookupTypedPath(
  context: RuntimeFileOperationArgs & { worktreeId: string; worktreePath: string },
  typedPath: TypedPath,
  options: { hideGitIgnored: boolean; followSymlinks: boolean; excludePaths?: string[] }
): Promise<TypedPathMatch> {
  const read = (relativePath: string): Promise<DirEntry[]> =>
    readRuntimeDirectory(
      context,
      relativePath ? joinPath(context.worktreePath, relativePath) : context.worktreePath,
      { followSymlinks: options.followSymlinks }
    ).catch(() => [])
  const excluded = buildExcludePathPrefixes(context.worktreePath, options.excludePaths)
  const listable = (path: string): boolean =>
    shouldIncludeQuickOpenPath(path) && !shouldExcludeQuickOpenRelPath(path, excluded)
  const isSearched = (entry: DirEntry): boolean => !entry.isSymlink || options.followSymlinks

  const [directory, listed] = await Promise.all([
    findDirectoryOnDisk(typedPath.directory, read, isSearched),
    read(typedPath.directory)
  ])
  if (directory === null || !listable(directory)) {
    return NO_TYPED_PATH_MATCH
  }
  const typed = lowerQuickOpenText(typedPath.name)
  const isTyped = (entry: DirEntry): boolean => lowerQuickOpenText(entry.name) === typed
  const entries = listed
    .filter((entry) => lowerQuickOpenText(entry.name).includes(typed))
    .sort((a, b) => Number(isTyped(b)) - Number(isTyped(a)))
  // A trailing slash names one folder; reading every child of it would be the scan this avoids.
  const folders = typed ? entries.filter((entry) => entry.isDirectory && isSearched(entry)) : []
  const nested = await Promise.all(
    folders
      .slice(0, MAX_NESTED_DIRECTORIES)
      .map(async (folder) =>
        (await read(`${directory}/${folder.name}`))
          .filter((entry) => !entry.isDirectory && isSearched(entry))
          .map((entry) => `${directory}/${folder.name}/${entry.name}`)
      )
  )
  const matched = [
    ...entries
      .filter((entry) => !entry.isDirectory && (isSearched(entry) || isTyped(entry)))
      .map((entry) => `${directory}/${entry.name}`),
    ...nested.flat()
  ].filter(listable)
  const candidates = matched.slice(0, MAX_FILES)
  const ignored = new Set(
    options.hideGitIgnored ? await getRuntimeGitIgnoredPaths(context, candidates) : []
  )
  const files = candidates.filter((path) => !ignored.has(path))
  const full = `${directory}/${typedPath.name}`
  return {
    files,
    exactPath:
      files.find((path) => path === full) ??
      files.find((path) => lowerQuickOpenText(path) === lowerQuickOpenText(full)) ??
      null,
    truncated: matched.length > MAX_FILES || folders.length > MAX_NESTED_DIRECTORIES
  }
}

/**
 * The directory as its host spells it: macOS and Windows open `sources/` for `Sources/`, and showing
 * the typed spelling would list one file twice and slip past name-based exclusions.
 */
async function findDirectoryOnDisk(
  directory: string,
  read: (relativePath: string) => Promise<DirEntry[]>,
  isSearched: (entry: DirEntry) => boolean
): Promise<string | null> {
  const segments = directory.split('/')
  const parents = await Promise.all(
    segments.map((_, index) => read(segments.slice(0, index).join('/')))
  )
  const names: string[] = []
  for (const [index, segment] of segments.entries()) {
    // Hosts report an unfollowed link as a non-directory; matching names first keeps it from
    // standing in for a real folder that differs only in case.
    const entries = parents[index]
    const found =
      entries.find((entry) => entry.name === segment) ??
      entries.find((entry) => lowerQuickOpenText(entry.name) === lowerQuickOpenText(segment))
    if (!found?.isDirectory || !isSearched(found)) {
      return null
    }
    names.push(found.name)
  }
  return names.join('/')
}
