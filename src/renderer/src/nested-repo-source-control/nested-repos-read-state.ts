import type { WorkspaceNestedReposStatus } from '../../../shared/nested-repo-source-control/types'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { isUnknownTaskFolderMethodError } from '@/runtime/source-control/git/runtime-task-folder-client'

/** Why the last read failed: a host too old to serve it, or the host's own reason. */
export type NestedReposFailure = { kind: 'outdated-host' } | { kind: 'failed'; reason: string }

export type NestedReposReadState = {
  /** The host and workspace the status belongs to; a status never outlives its key. */
  key: string
  status: WorkspaceNestedReposStatus | null
  failure: NestedReposFailure | null
}

/** An explicit unknown-method refusal names a host too old for this read; anything else is the host's reason. */
export function classifyNestedReposFailure(error: unknown): NestedReposFailure {
  return isUnknownTaskFolderMethodError(error)
    ? { kind: 'outdated-host' }
    : { kind: 'failed', reason: error instanceof Error ? error.message : String(error) }
}

export function nestedReposReadKey(
  target: RuntimeClientTarget | null,
  workspaceRoot: string
): string {
  return target === null
    ? 'none'
    : `${target.kind === 'local' ? 'local' : target.environmentId}\u0000${workspaceRoot}`
}

/** State for a host or workspace this component has not read yet; a result for another key is dropped. */
export function nestedReposStateForKey(
  state: NestedReposReadState,
  key: string
): NestedReposReadState {
  return state.key === key ? state : { key, status: null, failure: null }
}
