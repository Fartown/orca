import { useMemo, useRef, useState } from 'react'
import type { MultiRepoRepositoryStatus } from '../../../../shared/project/source-control/multi-repo-source-control-types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getRepoWorkingTreeFileDiff } from '@/nested-repo-source-control/nested-repo-source-control-client'
import { TaskFolderPrStatusBadge } from '@/components/right-sidebar/source-control/panel/TaskFolderPrStatusBadge'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { basename, dirname } from '@/lib/path'
import { STATUS_COLORS } from '@/lib/source-control/paths/git-path-decoration'
import { RepoBranchCompareSection } from './RepoBranchCompareSection'
import { RepoDiffBlock } from './RepoDiffBlock'

function statusDecorationColor(statusChar: string): string {
  if (statusChar === 'U') {
    return STATUS_COLORS.untracked
  }
  if (statusChar.includes('A')) {
    return STATUS_COLORS.added
  }
  if (statusChar.includes('D')) {
    return STATUS_COLORS.deleted
  }
  if (statusChar.includes('R')) {
    return STATUS_COLORS.renamed
  }
  return STATUS_COLORS.modified
}

/** A repository discovered inside the project, read-only: status, diffs, branch comparison, PR status. */
export function NestedRepoCard({
  target,
  repo
}: {
  target: RuntimeClientTarget
  repo: MultiRepoRepositoryStatus
}): React.JSX.Element {
  const t = useTranslate()
  const [openFilePath, setOpenFilePath] = useState<string | null>(null)
  const [diffByPath, setDiffByPath] = useState<Record<string, string>>({})
  const [loadingDiffPath, setLoadingDiffPath] = useState<string | null>(null)
  const diffRequestSeqRef = useRef(0)
  const prRepositories = useMemo(() => [repo], [repo])

  const handleToggleFileDiff = (filePath: string, untracked: boolean): void => {
    if (openFilePath === filePath) {
      setOpenFilePath(null)
      return
    }
    const seq = ++diffRequestSeqRef.current
    setOpenFilePath(filePath)
    setLoadingDiffPath(filePath)
    void getRepoWorkingTreeFileDiff(target, {
      repoRootPath: repo.rootPath,
      filePath,
      untracked
    }).then(
      (res) => {
        if (diffRequestSeqRef.current !== seq) {
          return
        }
        setDiffByPath((prev) => ({
          ...prev,
          [filePath]:
            res.diff.trim() || t('sourceControl.multiRepo.emptyDiff', 'No textual diff available')
        }))
        setLoadingDiffPath(null)
      },
      (error) => {
        if (diffRequestSeqRef.current !== seq) {
          return
        }
        setDiffByPath((prev) => ({
          ...prev,
          [filePath]: error instanceof Error ? error.message : String(error)
        }))
        setLoadingDiffPath(null)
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
        <TaskFolderPrStatusBadge repositories={prRepositories} members={[]} />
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
              const isDiffOpen = openFilePath === change.path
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
                      loading={loadingDiffPath === change.path}
                      diff={diffByPath[change.path]}
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <RepoBranchCompareSection target={target} repoRootPath={repo.rootPath} />
    </section>
  )
}
