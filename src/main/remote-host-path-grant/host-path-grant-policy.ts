import { isRuntimePathAbsolute } from '../../shared/file-access/cross-platform-path'

export const HOST_PATH_GRANT_REQUIRES_ABSOLUTE_MESSAGE = 'A host path grant needs an absolute path.'

export const HOST_PATH_GRANT_DIRECTORY_MESSAGE = 'A host path grant cannot name a directory.'

/** The path this host will mint a grant for, or `null` when the request is not addressable. */
export function hostGrantPathCandidate(absolutePath: unknown): string | null {
  if (typeof absolutePath !== 'string') {
    return null
  }
  const trimmed = absolutePath.trim()
  if (!trimmed || !isRuntimePathAbsolute(trimmed)) {
    return null
  }
  // Why: a control character cannot appear in a path a user meant to type, but can appear in one
  // that was assembled from terminal output or an agent reply.
  if (Array.from(trimmed).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) {
    return null
  }
  return trimmed
}
