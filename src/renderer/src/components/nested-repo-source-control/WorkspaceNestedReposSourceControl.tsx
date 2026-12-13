import { useMemo } from 'react'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { useRememberedRepoRoot } from '@/nested-repo-source-control/use-remembered-repo-root'
import { useWorkspaceNestedRepos } from '@/nested-repo-source-control/use-workspace-nested-repos'
import { TaskFolderPrStatusBadge } from '@/components/right-sidebar/source-control/panel/TaskFolderPrStatusBadge'
import { TaskFolderRepoFilterBar } from '@/components/right-sidebar/source-control/panel/TaskFolderRepoFilterBar'
import { taskFolderSourceControlTarget } from '@/runtime/source-control/git/runtime-task-folder-client'
import { useTranslate } from '@/i18n/use-translate'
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
 */
export function WorkspaceNestedReposSourceControl({
  hostId,
  worktreeId,
  workspaceRoot,
  anchorContent
}: WorkspaceNestedReposSourceControlProps): React.JSX.Element {
  const t = useTranslate()
  const target = useMemo(() => taskFolderSourceControlTarget(hostId), [hostId])
  const { status, failure, reload } = useWorkspaceNestedRepos(target, workspaceRoot)
  const nestedRepos = useMemo(
    () => (status?.snapshot.repositories ?? []).filter((repo) => repo.relativePath !== '.'),
    [status]
  )
  const nestedTotalChanges = useMemo(
    () => nestedRepos.reduce((sum, repo) => sum + repo.changes.length, 0),
    [nestedRepos]
  )
  const [selectedRepoRoot, setSelectedRepoRoot] = useRememberedRepoRoot(
    worktreeId,
    PROJECT_SELECTION,
    (root) => nestedRepos.some((repo) => repo.rootPath === root)
  )

  if (!target) {
    return <>{anchorContent}</>
  }
  if (nestedRepos.length === 0 && !status?.incomplete && !failure) {
    return <>{anchorContent}</>
  }

  const focusedRepo =
    selectedRepoRoot === PROJECT_SELECTION
      ? null
      : (nestedRepos.find((repo) => repo.rootPath === selectedRepoRoot) ?? null)

  return (
    <div className="flex flex-1 flex-col">
      {nestedRepos.length > 0 ? (
        <TaskFolderRepoFilterBar
          repositories={nestedRepos}
          totalChanges={nestedTotalChanges}
          selectedRepoRoot={selectedRepoRoot}
          onSelectRepoRoot={setSelectedRepoRoot}
          onRefresh={() => void reload()}
          rightSlot={<TaskFolderPrStatusBadge repositories={nestedRepos} members={[]} />}
        />
      ) : null}

      {status?.incomplete ? (
        <NestedReposIncompleteNotice reason={status.incomplete} onRefresh={() => void reload()} />
      ) : null}

      {failure ? (
        <p className="border-b border-border/60 px-3 py-1.5 text-2xs text-destructive">
          {t(
            'sourceControl.nestedRepos.loadFailed',
            'Could not read the repositories in this project: {{reason}}',
            { reason: failure }
          )}
        </p>
      ) : null}

      {focusedRepo ? (
        <NestedRepoCard target={target} repo={focusedRepo} />
      ) : (
        <>
          {anchorContent}
          {nestedRepos.length > 0 ? (
            <div className="border-t border-border/60 pb-2">
              <div className="px-3 pt-2 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t(
                  'sourceControl.nestedRepos.heading',
                  'Repositories in this project ({{count}})',
                  { count: nestedRepos.length }
                )}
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
      )}
    </div>
  )
}
