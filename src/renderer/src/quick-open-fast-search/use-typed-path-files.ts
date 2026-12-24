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
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { useWorktreesForRepo } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useFileListWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import type { QuickOpenSearchResult } from '../../../shared/quick-open/quick-open-result-heap'
import { isGitRepoKind } from '../../../shared/repository/repo-kind'
import {
  lookupTypedPath,
  narrowTypedPathMatch,
  NO_TYPED_PATH_MATCH,
  parseTypedPath,
  type TypedPath,
  type TypedPathMatch
} from './typed-path-lookup'

type FoundPath = { scope: string; typed: TypedPath; match: TypedPathMatch }

type TypedPathFiles = Pick<
  RuntimeFileListState,
  'files' | 'loading' | 'loadError' | 'truncated'
> & {
  exactPath: string | null
  /** The typed directory is still being read: an empty result is not a miss yet. */
  lookingUp: boolean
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
  const repo = useRepoById(worktree?.repoId ?? null)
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
  // A plain folder has no Git ignore rules, and asking for them there fails the whole lookup.
  const hideGitIgnored = !includeIgnored && repo !== null && isGitRepoKind(repo)
  const scope = JSON.stringify([
    worktreeId,
    environmentId,
    connectionId,
    hideGitIgnored,
    followSymlinks
  ])
  const looksUp =
    enabled && typed !== null && worktreeId !== null && worktreePath !== null && routed
  const [found, setFound] = useState<FoundPath | null>(null)

  useEffect(() => {
    if (!looksUp || !typed || !worktreeId || !worktreePath) {
      return
    }
    const settle = (match: TypedPathMatch): void => setFound({ scope, typed, match })
    if (!isHostInContact(environmentId, connectionId)) {
      settle(NO_TYPED_PATH_MATCH)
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
        { hideGitIgnored, followSymlinks, excludePaths }
      )
    )
      // Best effort: the full listing reports the host's own errors.
      .catch(() => NO_TYPED_PATH_MATCH)
      .then((match) => {
        if (!controller.signal.aborted) {
          settle(match)
        }
      })
    return () => controller.abort()
  }, [
    looksUp,
    typed,
    scope,
    worktreeId,
    worktreePath,
    environmentId,
    connectionId,
    hideGitIgnored,
    followSymlinks,
    excludePaths
  ])

  const { files: listed, loading, loadError, truncated } = listing
  const current = looksUp && found?.scope === scope ? found : null
  const match = useMemo(
    () =>
      !current || !typed
        ? NO_TYPED_PATH_MATCH
        : current.typed === typed
          ? current.match
          : narrowTypedPathMatch(current, typed),
    [current, typed]
  )
  const listedPaths = useMemo(() => new Set(listed), [listed])
  const files = useMemo(() => {
    const added = match.files.filter((path) => !listedPaths.has(path))
    return added.length > 0 ? [...added, ...listed] : listed
  }, [listed, listedPaths, match])
  const answered = match.files.length > 0
  return {
    files,
    exactPath: match.exactPath,
    lookingUp: looksUp && current?.typed !== typed,
    loading: loading && !answered,
    loadError: answered ? null : loadError,
    truncated: truncated || match.truncated || (answered && (loading || loadError !== null))
  }
}

/** The file named in full goes first; fuzzy scores may favor a longer path. */
export function rankTypedPathFirst(
  ranked: QuickOpenSearchResult[],
  exactPath: string | null
): QuickOpenSearchResult[] {
  return exactPath === null
    ? ranked
    : [{ path: exactPath, score: 0 }, ...ranked.filter(({ path }) => path !== exactPath)]
}
