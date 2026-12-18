import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, LoaderCircle } from 'lucide-react'
import type { GitBranchChangeEntry } from '../../../../shared/git/diff/git-diff-compare-types'
import type { RepoBranchCompareResult } from '../../../../shared/nested-repo-source-control/types'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  getRepoBranchCompare,
  getRepoBranchFileDiff
} from '@/nested-repo-source-control/nested-repo-source-control-client'
import {
  classifyNestedReposFailure,
  type NestedReposFailure
} from '@/nested-repo-source-control/nested-repos-read-state'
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

/** What one comparison read produced, with the file diffs opened under it. */
type BranchCompareRead = {
  /** The repository, base inputs and open count this read belongs to; a read never outlives its key. */
  key: string
  result: RepoBranchCompareResult | null
  failure: NestedReposFailure | null
  openPath: string | null
  diffByPath: Record<string, string>
  loadingPath: string | null
}

type RepoBranchCompareSectionProps = {
  target: RuntimeClientTarget
  repoRootPath: string
  /** A Task Folder member's workspace and id; the host then reads the member's configured base. */
  worktreeId?: string
  memberId?: string
  /** Open on mount. A card in a list leaves it closed, so listing repositories reads no comparison. */
  defaultOpen?: boolean
  /** Changes whenever the repository's status was read again, so an open comparison is read again. */
  refreshToken?: number
}

/** The committed changes of a repository's branch against its base, with per-file diffs. */
export function RepoBranchCompareSection({
  target,
  repoRootPath,
  worktreeId,
  memberId,
  defaultOpen = false,
  refreshToken
}: RepoBranchCompareSectionProps): React.JSX.Element | null {
  const t = useTranslate()
  const [openCount, setOpenCount] = useState(defaultOpen ? 1 : 0)
  const [read, setRead] = useState<BranchCompareRead | null>(null)
  const loadSeqRef = useRef(0)
  const diffSeqRef = useRef(0)
  const open = openCount > 0
  // Each opening, and each re-read of the repository's status, is a new read with its own key.
  const requestKey = open
    ? [repoRootPath, worktreeId ?? '', memberId ?? '', refreshToken ?? 0, openCount].join('\n')
    : null
  const current = read?.key === requestKey ? read : null

  useEffect(() => {
    if (requestKey === null) {
      return
    }
    const seq = ++loadSeqRef.current
    void getRepoBranchCompare(target, {
      repoRootPath,
      ...(worktreeId ? { worktreeId } : {}),
      ...(memberId ? { memberId } : {})
    }).then(
      (result) => {
        if (loadSeqRef.current === seq) {
          setRead({
            key: requestKey,
            result,
            failure: null,
            openPath: null,
            diffByPath: {},
            loadingPath: null
          })
        }
      },
      (error) => {
        if (loadSeqRef.current === seq) {
          setRead({
            key: requestKey,
            result: null,
            failure: classifyNestedReposFailure(error),
            openPath: null,
            diffByPath: {},
            loadingPath: null
          })
        }
      }
    )
  }, [requestKey, target, repoRootPath, worktreeId, memberId])

  /** Applies a change to the current read only; a late answer for an earlier read is dropped. */
  const updateCurrent = useCallback(
    (update: (prev: BranchCompareRead) => BranchCompareRead): void => {
      setRead((prev) => (prev?.key === requestKey ? update(prev) : prev))
    },
    [requestKey]
  )

  const handleToggleFile = (filePath: string): void => {
    if (!current) {
      return
    }
    if (current.openPath === filePath) {
      updateCurrent((prev) => ({ ...prev, openPath: null }))
      return
    }
    const seq = ++diffSeqRef.current
    const mergeBase = current.result?.summary?.mergeBase
    const headOid = current.result?.summary?.headOid
    updateCurrent((prev) => ({ ...prev, openPath: filePath }))
    if (!mergeBase || !headOid) {
      updateCurrent((prev) => ({
        ...prev,
        diffByPath: {
          ...prev.diffByPath,
          [filePath]: t('sourceControl.multiRepo.emptyDiff', 'No textual diff available')
        }
      }))
      return
    }
    updateCurrent((prev) => ({ ...prev, loadingPath: filePath }))
    void getRepoBranchFileDiff(target, { repoRootPath, mergeBase, headOid, filePath }).then(
      (res) => {
        if (diffSeqRef.current !== seq) {
          return
        }
        updateCurrent((prev) => ({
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
        if (diffSeqRef.current !== seq) {
          return
        }
        updateCurrent((prev) => ({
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

  // A host too old to serve the comparison leaves the card exactly as it was before.
  if (current?.failure?.kind === 'outdated-host') {
    return null
  }

  const result = current?.result ?? null
  const summary = result?.summary
  const label = t('sourceControl.nestedRepos.branchChanges', 'Branch changes')
  return (
    <div className="border-t border-border/50 px-3 py-1.5">
      <button
        type="button"
        onClick={() => setOpenCount(open ? 0 : openCount + 1)}
        className="flex w-full items-center gap-1.5 text-left text-2xs font-medium text-muted-foreground"
      >
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        {label}
      </button>
      {open ? (
        current === null ? (
          <div className="flex items-center gap-1.5 py-1 text-2xs text-muted-foreground">
            <LoaderCircle className="size-3 animate-spin" />
            {t('sourceControl.nestedRepos.loadingBranchChanges', 'Loading branch changes...')}
          </div>
        ) : current.failure ? (
          <p className="py-1 text-2xs text-destructive">{current.failure.reason}</p>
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
                  const isDiffOpen = current.openPath === entry.path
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
                          loading={current.loadingPath === entry.path}
                          diff={current.diffByPath[entry.path]}
                        />
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )
      ) : null}
    </div>
  )
}
