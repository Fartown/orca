import type {
  GitBranchChangeEntry,
  GitBranchCompareSummary
} from '../git/diff/git-diff-compare-types'
import type { MultiRepoWorkspaceStatusSnapshot } from '../project/source-control/multi-repo-source-control-types'

/** Why a bounded nested-repository discovery may have missed repositories. */
export type NestedRepoDiscoveryIncompleteReason = 'depth' | 'repos' | 'time'

export type WorkspaceNestedReposStatus = {
  snapshot: MultiRepoWorkspaceStatusSnapshot
  /** The first limit the scan reached, or null when the result is complete. */
  incomplete: NestedRepoDiscoveryIncompleteReason | null
}

export type RepoBranchCompareResult = {
  /** Null when no base branch could be resolved for this repository. */
  baseRef: string | null
  summary: GitBranchCompareSummary | null
  entries: GitBranchChangeEntry[]
}
