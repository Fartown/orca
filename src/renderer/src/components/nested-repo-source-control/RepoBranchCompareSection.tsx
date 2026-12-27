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

/** What one comparison read produced, with the file diff opened under it. */
type BranchCompareRead = {
  /** The host, repository, base inputs and open count this read belongs to; a read never outlives its key. */
  key: string
  result: RepoBranchCompareResult | null
  failure: NestedReposFailure | null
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
  refreshToken?: string | number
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
  const [openPath, setOpenPath] = useState<string | null>(null)
  const [read, setRead] = useState<BranchCompareRead | null>(null)
  const loadSeqRef = useRef(0)
  const diffSeqRef = useRef(0)
  const open = openCount > 0
  // Each opening, and each re-read of the repository's status, is a new read with its own key.
  const requestKey = open
    ? [
        target.kind === 'local' ? 'local' : target.environmentId,
        repoRootPath,
        worktreeId ?? '',
        memberId ?? '',
        refreshToken ?? 0,
        openCount
      ].join('\n')
    : null
  const current = read?.key === requestKey ? read : null

  /** Reads one file's diff under the read `key`; an answer for an earlier read or request is dropped. */
  const loadFileDiff = useCallback(
    (key: string, compared: RepoBranchCompareResult, filePath: string): void => {
      const seq = ++diffSeqRef.current
      const emptyDiff = t('sourceControl.nestedRepos.emptyDiff', 'No textual diff available')
      const update = (patch: Partial<BranchCompareRead>): void => {
        setRead((prev) => (prev?.key === key ? { ...prev, ...patch } : prev))
      }
      const mergeBase = compared.summary?.mergeBase
      const headOid = compared.summary?.headOid
      if (!mergeBase || !headOid) {
        update({ diffByPath: { [filePath]: emptyDiff }, loadingPath: null })
        return
      }
      update({ loadingPath: filePath })
      void getRepoBranchFileDiff(target, { repoRootPath, mergeBase, headOid, filePath }).then(
        (res) => {
          if (diffSeqRef.current !== seq) {
            return
          }
          update({ diffByPath: { [filePath]: res.diff.trim() || emptyDiff }, loadingPath: null })
        },
        (error) => {
          if (diffSeqRef.current !== seq) {
            return
          }
          update({
            diffByPath: { [filePath]: error instanceof Error ? error.message : String(error) },
            loadingPath: null
          })
        }
      )
    },
    [t, target, repoRootPath]
  )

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
      (compared) => {
        if (loadSeqRef.current === seq) {
          setRead({
            key: requestKey,
            result: compared,
            failure: null,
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
            diffByPath: {},
            loadingPath: null
          })
        }
      }
    )
  }, [requestKey, target, repoRootPath, worktreeId, memberId])

  const result = current?.result ?? null

  // A file left open stays open across a re-read, and its diff is read again with the comparison.
  useEffect(() => {
    if (requestKey === null || result === null || openPath === null) {
      return
    }
    if (result.entries.some((entry) => entry.path === openPath)) {
      loadFileDiff(requestKey, result, openPath)
    }
  }, [requestKey, result, openPath, loadFileDiff])

  const handleToggleFile = (filePath: string): void => {
    setOpenPath((opened) => (opened === filePath ? null : filePath))
  }

  // A host too old to serve the comparison leaves the card exactly as it was before.
  if (current?.failure?.kind === 'outdated-host') {
    return null
  }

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
