import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceNestedReposStatus } from '../../../shared/nested-repo-source-control/types'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  getReachableRuntimeEnvironmentIds,
  type RuntimeEnvironmentStoreSyncState
} from '@/app-shell/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { useSourceControlSectionActive } from '@/components/right-sidebar/source-control/panel/worktree-scope'
import {
  classifyNestedReposFailure,
  nestedReposReadKey,
  nestedReposStateForKey,
  type NestedReposFailure,
  type NestedReposReadState
} from './nested-repos-read-state'
import { getWorkspaceNestedRepos } from './nested-repo-source-control-client'

/** A paired runtime is read only while the shared connection layer lists it as in contact. */
export function isNestedReposHostReachable(
  state: RuntimeEnvironmentStoreSyncState,
  target: RuntimeClientTarget | null
): boolean {
  if (target === null) {
    return false
  }
  return (
    target.kind === 'local' ||
    getReachableRuntimeEnvironmentIds(state).includes(target.environmentId)
  )
}

type ReadOutcome =
  | { status: WorkspaceNestedReposStatus; failure: null }
  | { status: null; failure: NestedReposFailure }

function readNestedRepos(target: RuntimeClientTarget, workspaceRoot: string): Promise<ReadOutcome> {
  return getWorkspaceNestedRepos(target, { workspaceRoot }).then(
    (status) => ({ status, failure: null }),
    (error) => ({ status: null, failure: classifyNestedReposFailure(error) })
  )
}

/**
 * The repositories under a workspace root. A failed read keeps the last status of the same
 * workspace, labeled, instead of looking like a project without other repositories; another
 * workspace's status is never shown here. A paired host is read only while it is in contact and
 * the section is showing, and coming back into contact is what triggers the next read.
 */
export function useWorkspaceNestedRepos(
  target: RuntimeClientTarget | null,
  workspaceRoot: string
): {
  status: WorkspaceNestedReposStatus | null
  failure: NestedReposFailure | null
  reachable: boolean
  loading: boolean
  reload: () => Promise<void>
} {
  const key = nestedReposReadKey(target, workspaceRoot)
  const [state, setState] = useState<NestedReposReadState>(() => ({
    key,
    status: null,
    failure: null
  }))
  const [loading, setLoading] = useState(false)
  const loadSeqRef = useRef(0)
  // Subscribed by field, with a boolean result: a write to any other part of the store is not a wake.
  const reachable = useAppStoreFields(
    ['runtimeEnvironments', 'settings', 'sshStateByEnvironment', 'runtimeStatusByEnvironmentId'],
    (state) => isNestedReposHostReachable(state, target)
  )
  // The panel's section may be mounted while another sidebar section is showing; read only while it shows.
  const active = useSourceControlSectionActive()
  const current = nestedReposStateForKey(state, key)

  const reload = useCallback(async (): Promise<void> => {
    if (!target) {
      return
    }
    const seq = ++loadSeqRef.current
    const readKey = nestedReposReadKey(target, workspaceRoot)
    setLoading(true)
    const outcome = await readNestedRepos(target, workspaceRoot)
    if (loadSeqRef.current !== seq) {
      return
    }
    // The newest read is always kept, even when the workspace changed since it started; a failed
    // read keeps the last status of the same workspace only.
    setState((prev) => ({
      key: readKey,
      status: outcome.status ?? (prev.key === readKey ? prev.status : null),
      failure: outcome.failure
    }))
    setLoading(false)
  }, [target, workspaceRoot])

  useEffect(() => {
    if (!target || !reachable || !active) {
      return
    }
    void reload()
  }, [target, workspaceRoot, reachable, active, reload])

  return {
    status: current.status,
    failure: current.failure,
    reachable,
    loading,
    reload: () => (reachable && active ? reload() : Promise.resolve())
  }
}
