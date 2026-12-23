import { useMemo } from 'react'
import { RefreshCw } from 'lucide-react'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  rememberedRepoRootKey,
  useRememberedRepoRoot
} from '@/nested-repo-source-control/use-remembered-repo-root'
import { useWorkspaceNestedRepos } from '@/nested-repo-source-control/use-workspace-nested-repos'
import { TaskFolderPrStatusBadge } from '@/components/right-sidebar/source-control/panel/TaskFolderPrStatusBadge'
import { TaskFolderRepoFilterBar } from '@/components/right-sidebar/source-control/panel/TaskFolderRepoFilterBar'
import { TaskFolderStatusError } from '@/components/right-sidebar/source-control/panel/TaskFolderStatusError'
import { useWslHostReadOutage } from '@/components/wsl-host-stopped/use-stopped-wsl-host'
import { WslHostStoppedNotice } from '@/components/wsl-host-stopped/WslHostStoppedNotice'
import {
  taskFolderSourceControlTarget,
  type TaskFolderSourceControlRoute
} from '@/runtime/source-control/git/runtime-task-folder-client'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { NestedRepoCard } from './NestedRepoCard'
import { NestedReposIncompleteNotice } from './NestedReposIncompleteNotice'

/** The filter bar's "All repos" selection: the project's own panel plus the nested repositories. */
const PROJECT_SELECTION = 'all'

type WorkspaceNestedReposSourceControlProps = {
  hostId: ExecutionHostId | null | undefined
  worktreeId: string
  workspaceRoot: string
  anchorContent: React.ReactNode
}

/**
 * Source Control for a Git workspace: the project's own panel, plus the repositories nested inside
 * it. A host without a route (SSH) and a project without nested repositories keep the panel as is.
 * The project's panel stays the first child of its scroller, so a scan result arriving later never
 * remounts it; the section's own rows are ordered before it.
 */
export function WorkspaceNestedReposSourceControl({
  hostId,
  worktreeId,
  workspaceRoot,
  anchorContent
}: WorkspaceNestedReposSourceControlProps): React.JSX.Element {
  const t = useTranslate()
  const target = useMemo(() => taskFolderSourceControlTarget(hostId), [hostId])
  const { status, failure, reachable, reload } = useWorkspaceNestedRepos(target, workspaceRoot)
  const nestedRepos = useMemo(() => status?.snapshot.repositories ?? [], [status])
  const nestedTotalChanges = useMemo(
    () => nestedRepos.reduce((sum, repo) => sum + repo.changes.length, 0),
    [nestedRepos]
  )
  // The filter bar shows a bare name; a relative path tells `apps/web` from `services/web`.
  const filterBarRepos = useMemo(
    () => nestedRepos.map((repo) => ({ ...repo, displayName: repo.relativePath })),
    [nestedRepos]
  )
  const [selectedRepoRoot, setSelectedRepoRoot] = useRememberedRepoRoot(
    rememberedRepoRootKey(hostId, worktreeId),
    PROJECT_SELECTION,
    (root) => nestedRepos.some((repo) => repo.rootPath === root)
  )
  const outage = useWslHostReadOutage(worktreeId)
  const route = useMemo<TaskFolderSourceControlRoute | null>(
    () => (target ? { target, worktreeId, hostId: hostId ?? null } : null),
    [target, worktreeId, hostId]
  )

  if (!target || !route) {
    return <>{anchorContent}</>
  }
  if (nestedRepos.length === 0 && !status?.incomplete && !failure) {
    return <>{anchorContent}</>
  }

  const refreshToken = status?.snapshot.scannedAt ?? 0
  const refreshButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      onClick={() => void reload()}
      aria-label={t('sourceControl.multiRepo.refresh', 'Refresh repositories')}
    >
      <RefreshCw className="size-3" />
    </Button>
  )
  const filterBar =
    nestedRepos.length > 0 ? (
      <div className="order-first">
        <TaskFolderRepoFilterBar
          repositories={filterBarRepos}
          totalChanges={nestedTotalChanges}
          selectedRepoRoot={selectedRepoRoot}
          onSelectRepoRoot={setSelectedRepoRoot}
          onRefresh={() => void reload()}
          rightSlot={
            target.kind === 'local' ? (
              <TaskFolderPrStatusBadge route={route} repositories={nestedRepos} members={[]} />
            ) : null
          }
        />
      </div>
    ) : null

  const focusedRepo =
    selectedRepoRoot === PROJECT_SELECTION
      ? null
      : (nestedRepos.find((repo) => repo.rootPath === selectedRepoRoot) ?? null)
  if (focusedRepo) {
    return (
      <>
        {filterBar}
        <NestedRepoCard
          key={focusedRepo.rootPath}
          route={route}
          repo={focusedRepo}
          refreshToken={refreshToken}
        />
      </>
    )
  }

  return (
    <>
      {anchorContent}
      {filterBar}
      {status?.incomplete ? (
        <div className="order-first">
          <NestedReposIncompleteNotice reason={status.incomplete} onRefresh={() => void reload()} />
        </div>
      ) : null}
      {failure ? (
        outage ? (
          <WslHostStoppedNotice
            environmentId={outage.environmentId}
            distro={outage.distro}
            connecting={outage.connecting}
            className="order-first py-3 text-xs"
          />
        ) : (
          <div className="order-first flex items-start gap-2 border-b border-border/60 px-3 py-1.5 text-2xs text-muted-foreground">
            <span className="min-w-0 flex-1">
              {failure.kind === 'outdated-host' ? (
                <TaskFolderStatusError route={route} failure={failure} inline />
              ) : (
                t(
                  'sourceControl.nestedRepos.loadFailed',
                  'Could not read the repositories in this project: {{reason}}',
                  { reason: failure.reason }
                )
              )}
            </span>
            {reachable ? refreshButton : null}
          </div>
        )
      ) : !reachable ? (
        <p className="order-first border-b border-border/60 px-3 py-1.5 text-2xs text-muted-foreground">
          {t(
            'sourceControl.nestedRepos.outOfContact',
            'The host is out of contact. Showing the last repositories read from it.'
          )}
        </p>
      ) : null}
      {nestedRepos.length > 0 ? (
        <div className="border-t border-border/60 pb-2">
          <div className="px-3 pt-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('sourceControl.nestedRepos.heading', 'Repositories in this project ({{count}})', {
              count: nestedRepos.length
            })}
          </div>
          <ul>
            {nestedRepos.map((repo) => (
              <li key={repo.rootPath}>
                <button
                  type="button"
                  onClick={() => setSelectedRepoRoot(repo.rootPath)}
                  className="flex w-full items-center gap-2 px-3 py-1 text-left transition-colors hover:bg-accent/60"
                >
                  <span className="truncate text-xs font-medium text-foreground">
                    {repo.displayName}
                  </span>
                  <span className="truncate font-mono text-2xs text-muted-foreground/75">
                    {repo.relativePath}
                  </span>
                  {repo.branch ? (
                    <span className="truncate font-mono text-2xs text-muted-foreground">
                      {repo.branch}
                    </span>
                  ) : null}
                  <span className="ml-auto min-w-4 shrink-0 text-right text-2xs font-medium tabular-nums text-muted-foreground">
                    {repo.changes.length}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  )
}
