import { useMemo, useRef, useState } from 'react'
import type { MultiRepoRepositoryStatus } from '../../../../shared/project/source-control/multi-repo-source-control-types'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'
import { getRepoWorkingTreeFileDiff } from '@/nested-repo-source-control/nested-repo-source-control-client'
import { TaskFolderPrStatusBadge } from '@/components/right-sidebar/source-control/panel/TaskFolderPrStatusBadge'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { basename, dirname } from '@/lib/path'
import { RepoBranchCompareSection } from './RepoBranchCompareSection'
import { RepoDiffBlock } from './RepoDiffBlock'
import { statusDecorationColor } from './repo-diff-format'

/** The working-tree diffs opened under one card, with the status read they belong to. */
type WorkingTreeDiffs = {
  /** The status read these diffs were opened under; a diff never outlives its read. */
  token: number
  openFilePath: string | null
  diffByPath: Record<string, string>
  loadingPath: string | null
}

const NO_DIFFS: Omit<WorkingTreeDiffs, 'token'> = {
  openFilePath: null,
  diffByPath: {},
  loadingPath: null
}

/** A repository discovered inside the project, read-only: status, diffs, branch comparison, PR status. */
export function NestedRepoCard({
  route,
  repo,
  refreshToken
}: {
  route: TaskFolderSourceControlRoute
  repo: MultiRepoRepositoryStatus
  refreshToken: number
}): React.JSX.Element {
  const t = useTranslate()
  const [diffs, setDiffs] = useState<WorkingTreeDiffs>({ token: refreshToken, ...NO_DIFFS })
  const diffRequestSeqRef = useRef(0)
  const prRepositories = useMemo(() => [repo], [repo])
  // A status read again shows the files as they are now: diffs opened under the earlier read are dropped.
  const current = diffs.token === refreshToken ? diffs : { token: refreshToken, ...NO_DIFFS }
  const updateDiffs = (
    token: number,
    update: (prev: WorkingTreeDiffs) => Omit<WorkingTreeDiffs, 'token'>
  ): void => {
    setDiffs((prev) => (prev.token === token ? { token, ...update(prev) } : prev))
  }

  const handleToggleFileDiff = (filePath: string, untracked: boolean): void => {
    if (current.openFilePath === filePath) {
      updateDiffs(refreshToken, (prev) => ({ ...prev, openFilePath: null }))
      return
    }
    const token = refreshToken
    const seq = ++diffRequestSeqRef.current
    updateDiffs(token, (prev) => ({ ...prev, openFilePath: filePath, loadingPath: filePath }))
    void getRepoWorkingTreeFileDiff(route.target, {
      repoRootPath: repo.rootPath,
      filePath,
      untracked
    }).then(
      (res) => {
        if (diffRequestSeqRef.current !== seq) {
          return
        }
        updateDiffs(token, (prev) => ({
          ...prev,
          diffByPath: {
            ...prev.diffByPath,
            [filePath]:
              res.diff.trim() || t('sourceControl.multiRepo.emptyDiff', 'No textual diff available')
          },
          loadingPath: null
        }))
      },
      (error) => {
        if (diffRequestSeqRef.current !== seq) {
          return
        }
        updateDiffs(token, (prev) => ({
          ...prev,
          diffByPath: {
            ...prev.diffByPath,
            [filePath]: error instanceof Error ? error.message : String(error)
          },
          loadingPath: null
        }))
      }
    )
  }

  return (
    <section>
      <div className="flex items-center gap-1.5 px-2.5 py-1.5">
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <span className="truncate text-xs font-semibold text-foreground">{repo.displayName}</span>
          <span className="truncate font-mono text-2xs text-muted-foreground" title={repo.rootPath}>
            {repo.relativePath}
          </span>
          {repo.branch ? (
            <span className="truncate font-mono text-2xs text-muted-foreground">{repo.branch}</span>
          ) : null}
        </div>
        {/* A discovered repository is not registered, so only this computer can look up its review. */}
        {route.target.kind === 'local' ? (
          <TaskFolderPrStatusBadge route={route} repositories={prRepositories} members={[]} />
        ) : null}
        <span className="min-w-4 shrink-0 text-right text-2xs font-medium tabular-nums text-muted-foreground">
          {repo.changes.length}
        </span>
      </div>
      <p className="px-3 pb-1 text-2xs text-muted-foreground">
        {t(
          'sourceControl.nestedRepos.readOnly',
          'Read-only. Add this repository as a project member to commit and push.'
        )}
      </p>

      <div className="pb-1.5">
        {repo.error ? (
          <p className="px-3 py-1 text-2xs text-destructive">{repo.error}</p>
        ) : repo.changes.length === 0 ? (
          <p className="px-3 py-1 text-2xs text-muted-foreground">
            {t('sourceControl.multiRepo.clean', 'Working tree clean')}
          </p>
        ) : (
          <ul>
            {repo.changes.map((change) => {
              const isDiffOpen = current.openFilePath === change.path
              const statusChar = change.untracked
                ? 'U'
                : change.staged && change.unstaged
                  ? `${change.indexStatus}${change.worktreeStatus}`
                  : change.staged
                    ? change.indexStatus
                    : change.worktreeStatus
              const parentDir = dirname(change.path)
              return (
                <li key={change.path}>
                  <button
                    type="button"
                    onClick={() => handleToggleFileDiff(change.path, change.untracked)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1 text-left transition-colors hover:bg-accent/60',
                      isDiffOpen && 'bg-accent/50'
                    )}
                  >
                    <FileTypeIcon filePath={change.path} className="size-3.5 shrink-0" />
                    <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                      <span className="truncate text-xs text-foreground">
                        {basename(change.path)}
                      </span>
                      {parentDir === '.' ? null : (
                        <span className="truncate text-2xs text-muted-foreground/75">
                          {parentDir}
                        </span>
                      )}
                    </span>
                    <span
                      className="shrink-0 font-mono text-2xs font-semibold"
                      style={{ color: statusDecorationColor(statusChar) }}
                    >
                      {statusChar}
                    </span>
                  </button>
                  {isDiffOpen ? (
                    <RepoDiffBlock
                      loading={current.loadingPath === change.path}
                      diff={current.diffByPath[change.path]}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <RepoBranchCompareSection
        target={route.target}
        repoRootPath={repo.rootPath}
        defaultOpen
        refreshToken={refreshToken}
      />
    </section>
  )
}
