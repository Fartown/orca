import { useCallback, useEffect, useRef, useState } from 'react'
import type { WorkspaceNestedReposStatus } from '../../../shared/nested-repo-source-control/types'
import type { RuntimeClientTarget } from '../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getWorkspaceNestedRepos } from './nested-repo-source-control-client'

type ReadOutcome =
  | { status: WorkspaceNestedReposStatus; failure: null }
  | { status: null; failure: string }

function readNestedRepos(target: RuntimeClientTarget, workspaceRoot: string): Promise<ReadOutcome> {
  return getWorkspaceNestedRepos(target, { workspaceRoot }).then(
    (status) => ({ status, failure: null }),
    (error) => ({ status: null, failure: error instanceof Error ? error.message : String(error) })
  )
}

/**
 * The repositories under a workspace root. A failed read keeps the last status, labeled, instead
 * of looking like a project without other repositories.
 */
export function useWorkspaceNestedRepos(
  target: RuntimeClientTarget | null,
  workspaceRoot: string
): {
  status: WorkspaceNestedReposStatus | null
  failure: string | null
  loading: boolean
  reload: () => Promise<void>
} {
  const [status, setStatus] = useState<WorkspaceNestedReposStatus | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const loadSeqRef = useRef(0)

  const reload = useCallback(async (): Promise<void> => {
    if (!target) {
      return
    }
    const seq = ++loadSeqRef.current
    setLoading(true)
    const outcome = await readNestedRepos(target, workspaceRoot)
    if (loadSeqRef.current !== seq) {
      return
    }
    if (outcome.status) {
      setStatus(outcome.status)
      setFailure(null)
    } else {
      setFailure(outcome.failure)
    }
    setLoading(false)
  }, [target, workspaceRoot])

  useEffect(() => {
    void reload()
  }, [reload])

  return { status, failure, loading, reload }
}
