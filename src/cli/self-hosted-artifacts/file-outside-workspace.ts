import { isRuntimePathAbsolute } from '../../shared/file-access/cross-platform-path'
import { RuntimeClientError } from '../runtime/connection/types'

/** The host answers a path outside the workspace with only its wire code. */
export function fileOutsideWorkspaceError(
  error: unknown,
  path: unknown
): RuntimeClientError | undefined {
  if (
    !(error instanceof RuntimeClientError) ||
    error.message !== 'invalid_relative_path' ||
    typeof path !== 'string' ||
    !isRuntimePathAbsolute(path)
  ) {
    return undefined
  }
  return new RuntimeClientError(
    'invalid_argument',
    `${path} is outside this workspace, so it cannot be opened as a tab here. Nothing was opened.`,
    {
      nextSteps: [
        'If another Orca workspace holds it, pass that one with --worktree.',
        'If the user asked to see it through Orca artifacts, run `orca artifacts share` with this same path. Do not open or share a copy instead.'
      ]
    }
  )
}
