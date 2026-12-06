import { resolve as resolvePath } from 'node:path'
import {
  isPathInsideOrEqual,
  isRuntimePathAbsolute,
  isWindowsAbsolutePathLike,
  normalizeRuntimePathForComparison,
  resolveRuntimePath
} from './cross-platform-path'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../execution-host/execution-host'

export type ResolveRealPath = (lexicalPath: string) => string | null

/**
 * Whether a workspace path contains cwd, and its comparison key for ranking.
 * When `resolveRealPath` is provided, paths on the caller's own local filesystem compare by
 * filesystem identity so symlink aliases match; paths on another host or without a resolver
 * compare lexically without touching the local filesystem.
 */
export function createWorkspaceCwdContainment(
  cwd: string,
  callerHostId: ExecutionHostId,
  resolveRealPath?: ResolveRealPath
): (path: string, onCallerFilesystem: boolean) => string | null {
  const realPaths = new Map<string, string>()
  const realPathOf = (lexical: string): string => {
    if (!resolveRealPath) {
      return lexical
    }
    let real = realPaths.get(lexical)
    if (real === undefined) {
      real = resolveRealPath(lexical) ?? lexical
      realPaths.set(lexical, real)
    }
    return real
  }

  const local = callerHostId === LOCAL_EXECUTION_HOST_ID
  const lexicalPath = (path: string, onCallerFilesystem: boolean): string => {
    if (local && onCallerFilesystem) {
      return resolvePath(path)
    }
    const flavor = isWindowsAbsolutePathLike(path) ? 'windows' : 'posix'
    return isRuntimePathAbsolute(path, flavor) ? resolveRuntimePath(path, path, flavor) : path
  }
  const lexicalCwd = lexicalPath(cwd, true)
  const realCwd = local ? realPathOf(lexicalCwd) : lexicalCwd
  return (path, onCallerFilesystem) => {
    const lexical = lexicalPath(path, onCallerFilesystem)
    const real = local && onCallerFilesystem ? realPathOf(lexical) : lexical
    return isPathInsideOrEqual(real, realCwd) || isPathInsideOrEqual(lexical, lexicalCwd)
      ? normalizeRuntimePathForComparison(real)
      : null
  }
}

/** Unstamped rows belong to the answering Orca, as the caller-host rule treats them. */
export function isWorkspaceOnCallerFilesystem(row: {
  hostId?: string | null
  hostUnresolved?: true
}): boolean {
  return !row.hostUnresolved && (!row.hostId || row.hostId === LOCAL_EXECUTION_HOST_ID)
}
