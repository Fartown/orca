import { useEffect, useMemo, useState } from 'react'
import {
  getRuntimeFileListTarget,
  useKeyedExcludeRequest
} from '@/components/file-actions/quick-open/quick-open-file-list-target'
import type { RuntimeFileListState } from '@/components/file-actions/quick-open/quick-open-file-list'
import {
  getFileExplorerOperationRoute,
  useFileListOperationOwner
} from '@/components/right-sidebar/file-explorer/navigation/file-explorer-operation-owner'
import {
  getReachableRuntimeEnvironmentIds,
  pickRuntimeEnvironmentSyncState
} from '@/hooks/ipc-events/runtime-events/runtime-environment-subscription-selection'
import { workspaceFileRoot } from '@/lib/files/search/workspace-file-root'
import { debounceRuntimeFileRequest } from '@/runtime/files/runtime-file-request-debounce'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { useWorktreesForRepo } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useFileListWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import {
  lookupTypedPath,
  NO_TYPED_PATH_MATCH,
  parseTypedPath,
  type TypedPathMatch
} from './typed-path-lookup'

type TypedPathFiles = Pick<
  RuntimeFileListState,
  'files' | 'loading' | 'loadError' | 'truncated'
> & {
  exactPath: string | null
}

/** The shared connection layer decides; a lookup never reaches for a host that is out of contact. */
function isHostInContact(environmentId: string | null, connectionId: string | undefined): boolean {
  const state = useAppStore.getState()
  if (environmentId !== null) {
    return getReachableRuntimeEnvironmentIds(
      pickRuntimeEnvironmentSyncState(state, readRuntimeStatuses())
    ).includes(environmentId)
  }
  return !connectionId || state.sshConnectionStates.get(connectionId)?.status === 'connected'
}

/**
 * Adds the files a typed path names to the listing, ahead of its full scan. The listing still
 * lands behind them, so nothing it would have found is lost.
 */
export function useTypedPathFiles(
  listing: RuntimeFileListState,
  { enabled, worktreeId, query }: { enabled: boolean; worktreeId: string | null; query: string }
): TypedPathFiles {
  const worktree = useFileListWorktree(worktreeId)
  const worktreePath = workspaceFileRoot(worktree)
  const repoWorktrees = useWorktreesForRepo(worktree?.repoId ?? null)
  const target = useMemo(
    () => getRuntimeFileListTarget(worktreeId, worktreePath, repoWorktrees),
    [repoWorktrees, worktreeId, worktreePath]
  )
  const excludePaths = useKeyedExcludeRequest(target.excludeRequest).paths
  const owner = useFileListOperationOwner(worktreeId)
  const route = getFileExplorerOperationRoute(owner)
  const environmentId = owner.kind === 'runtime' ? owner.environmentId : null
  const connectionId = route?.connectionId
  const routed = route !== null
  const includeIgnored = useAppStoreKey(
    'settings',
    (settings) => settings?.showGitIgnoredFiles ?? true
  )
  const followSymlinks = useAppStoreKey(
    'settings',
    (settings) => settings?.followSymlinkedDirectories ?? false
  )
  const typed = useMemo(() => parseTypedPath(query), [query])
  const lookupKey = JSON.stringify([worktreeId, environmentId, connectionId, query])
  const [found, setFound] = useState<{ key: string; match: TypedPathMatch } | null>(null)

  useEffect(() => {
    if (!enabled || !typed || !worktreeId || !worktreePath || !routed) {
      return
    }
    if (!isHostInContact(environmentId, connectionId)) {
      return
    }
    const controller = new AbortController()
    void debounceRuntimeFileRequest(120, controller.signal, () =>
      lookupTypedPath(
        {
          target: runtimeTargetForOwnerEnvironment(environmentId),
          worktreeId,
          worktreePath,
          connectionId
        },
        typed,
        { includeIgnored, followSymlinks, excludePaths }
      )
    )
      .then((match) => {
        if (!controller.signal.aborted) {
          setFound({ key: lookupKey, match })
        }
      })
      // Best effort: the full listing reports the host's own errors.
      .catch(() => undefined)
    return () => controller.abort()
  }, [
    enabled,
    typed,
    lookupKey,
    worktreeId,
    worktreePath,
    routed,
    environmentId,
    connectionId,
    includeIgnored,
    followSymlinks,
    excludePaths
  ])

  const { files: listed, loading, loadError, truncated } = listing
  const match = enabled && found?.key === lookupKey ? found.match : NO_TYPED_PATH_MATCH
  const listedPaths = useMemo(() => new Set(listed), [listed])
  const files = useMemo(() => {
    const added = match.files.filter((path) => !listedPaths.has(path))
    return added.length > 0 ? [...added, ...listed] : listed
  }, [listed, listedPaths, match])
  const answered = match.files.length > 0
  return {
    files,
    exactPath: match.exactPath,
    loading: loading && !answered,
    loadError: answered ? null : loadError,
    truncated: truncated || (answered && (loading || loadError !== null))
  }
}

/** The file named in full goes first; fuzzy scores may favor a longer path. */
export function rankTypedPathFirst<T extends { path: string }>(
  ranked: T[],
  exactPath: string | null
): T[] {
  const exact = ranked.find((item) => item.path === exactPath)
  return exact ? [exact, ...ranked.filter((item) => item !== exact)] : ranked
}
