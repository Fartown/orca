import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { GitBranchChangeEntry } from '../../../../shared/git/diff/git-diff-compare-types'
import type { RepoBranchCompareResult } from '../../../../shared/nested-repo-source-control/types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  getRepoBranchCompare,
  getRepoBranchFileDiff
} from '@/nested-repo-source-control/nested-repo-source-control-client'
import { FileTypeIcon } from '@/components/icons/FileTypeIcon'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { basename, dirname } from '@/lib/path'
import { STATUS_COLORS } from '@/lib/source-control/paths/git-path-decoration'
import { RepoDiffBlock } from './RepoDiffBlock'

const STATUS_LETTERS: Record<GitBranchChangeEntry['status'], string> = {
  modified: 'M',
  added: 'A',
  deleted: 'D',
  renamed: 'R',
  copied: 'C'
}

type RepoBranchCompareSectionProps = {
  target: RuntimeClientTarget
  repoRootPath: string
  /** A Task Folder member's workspace and id; the host then reads the member's configured base. */
  worktreeId?: string
  memberId?: string
}

/** The committed changes of a repository's branch against its base, with per-file diffs. */
export function RepoBranchCompareSection({
  target,
  repoRootPath,
  worktreeId,
  memberId
}: RepoBranchCompareSectionProps): React.JSX.Element {
  const t = useTranslate()
  const [result, setResult] = useState<RepoBranchCompareResult | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [diffByPath, setDiffByPath] = useState<Record<string, string>>({})
  const [loadingPath, setLoadingPath] = useState<string | null>(null)
  const loadSeqRef = useRef(0)
  const diffSeqRef = useRef(0)

  useEffect(() => {
    const seq = ++loadSeqRef.current
    setLoading(true)
    setFailure(null)
    setResult(null)
    setOpenPath(null)
    setDiffByPath({})
    void getRepoBranchCompare(target, {
      repoRootPath,
      ...(worktreeId ? { worktreeId } : {}),
      ...(memberId ? { memberId } : {})
    }).then(
      (next) => {
        if (loadSeqRef.current === seq) {
          setResult(next)
          setLoading(false)
        }
      },
      (error) => {
        if (loadSeqRef.current === seq) {
          setFailure(error instanceof Error ? error.message : String(error))
          setLoading(false)
        }
      }
    )
  }, [target, repoRootPath, worktreeId, memberId])

  const handleToggleFile = (filePath: string): void => {
    if (openPath === filePath) {
      setOpenPath(null)
      return
    }
    const seq = ++diffSeqRef.current
    setOpenPath(filePath)
    const mergeBase = result?.summary?.mergeBase
    const headOid = result?.summary?.headOid
    if (!mergeBase || !headOid) {
      setDiffByPath((prev) => ({
        ...prev,
        [filePath]: t('sourceControl.multiRepo.emptyDiff', 'No textual diff available')
      }))
      return
    }
    setLoadingPath(filePath)
    void getRepoBranchFileDiff(target, { repoRootPath, mergeBase, headOid, filePath }).then(
      (res) => {
        if (diffSeqRef.current !== seq) {
          return
        }
        setDiffByPath((prev) => ({
          ...prev,
          [filePath]:
            res.diff.trim() || t('sourceControl.multiRepo.emptyDiff', 'No textual diff available')
        }))
        setLoadingPath(null)
      },
      (error) => {
        if (diffSeqRef.current !== seq) {
          return
        }
        setDiffByPath((prev) => ({
          ...prev,
          [filePath]: error instanceof Error ? error.message : String(error)
        }))
        setLoadingPath(null)
      }
    )
  }

  const summary = result?.summary
  return (
    <div className="border-t border-border/50 px-3 py-1.5">
      <div className="text-2xs font-medium text-muted-foreground">
        {t('sourceControl.nestedRepos.branchChanges', 'Branch changes')}
      </div>
      {loading ? (
        <div className="flex items-center gap-1.5 py-1 text-2xs text-muted-foreground">
          <LoaderCircle className="size-3 animate-spin" />
          {t('sourceControl.nestedRepos.loadingBranchChanges', 'Loading branch changes...')}
        </div>
      ) : failure ? (
        <p className="py-1 text-2xs text-destructive">{failure}</p>
      ) : !result?.baseRef || !summary ? (
        <p className="py-1 text-2xs text-muted-foreground">
          {t('sourceControl.nestedRepos.noBaseBranch', 'No base branch to compare with.')}
        </p>
      ) : summary.status !== 'ready' ? (
        <p className="py-1 text-2xs text-muted-foreground">
          {summary.errorMessage ??
            t('sourceControl.nestedRepos.branchCompareUnavailable', 'Comparison is unavailable.')}
        </p>
      ) : (
        <>
          <p className="py-1 font-mono text-2xs text-muted-foreground">
            {t(
              'sourceControl.nestedRepos.branchCompareSummary',
              '{{base}} ← {{head}} · {{ahead}} ahead, {{behind}} behind',
              {
                base: summary.baseRef,
                head: summary.compareRef,
                ahead: summary.commitsAhead ?? 0,
                behind: summary.commitsBehind ?? 0
              }
            )}
          </p>
          {result.entries.length === 0 ? (
            <p className="py-1 text-2xs text-muted-foreground">
              {t(
                'sourceControl.nestedRepos.noBranchChanges',
                'No committed changes on this branch.'
              )}
            </p>
          ) : (
            <ul>
              {result.entries.map((entry) => {
                const isDiffOpen = openPath === entry.path
                const parentDir = dirname(entry.path)
                return (
                  <li key={entry.path}>
                    <button
                      type="button"
                      onClick={() => handleToggleFile(entry.path)}
                      className={cn(
                        'flex w-full items-center gap-2 px-1 py-1 text-left transition-colors hover:bg-accent/60',
                        isDiffOpen && 'bg-accent/50'
                      )}
                    >
                      <FileTypeIcon filePath={entry.path} className="size-3.5 shrink-0" />
                      <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                        <span className="truncate text-xs text-foreground">
                          {basename(entry.path)}
                        </span>
                        {parentDir === '.' ? null : (
                          <span className="truncate text-2xs text-muted-foreground/75">
                            {parentDir}
                          </span>
                        )}
                      </span>
                      {entry.added !== undefined || entry.removed !== undefined ? (
                        <span className="shrink-0 font-mono text-2xs tabular-nums">
                          <span className="text-status-success">+{entry.added ?? 0}</span>{' '}
                          <span className="text-destructive">-{entry.removed ?? 0}</span>
                        </span>
                      ) : null}
                      <span
                        className="shrink-0 font-mono text-2xs font-semibold"
                        style={{ color: STATUS_COLORS[entry.status] }}
                      >
                        {STATUS_LETTERS[entry.status]}
                      </span>
                    </button>
                    {isDiffOpen ? (
                      <RepoDiffBlock
                        loading={loadingPath === entry.path}
                        diff={diffByPath[entry.path]}
                      />
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
