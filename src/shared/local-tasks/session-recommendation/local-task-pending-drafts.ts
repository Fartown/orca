import { isAiVaultAgent } from '../../ai-vault/contracts/ai-vault-types'
import type { LocalTaskRecommendation } from './local-task-recommendation-schemas'

const ARCHIVE_AFTER_MS = 14 * 24 * 60 * 60 * 1000

type Entry = { row: LocalTaskRecommendation }

export type LocalTaskPendingDraftGroups<T extends Entry> = {
  open: T[]
  closed: T[]
  /** Closed for two weeks or more; shown folded. */
  archived: T[]
}

/** A running session's draft nobody answered yet. */
export function isLocalTaskOpenPendingDraft(row: LocalTaskRecommendation): boolean {
  return row.state === 'pending' && row.draft !== null
}

/**
 * Drafts nobody answered, as the list shows them: running sessions by latest update, then ended
 * ones by when they ended, those ended two weeks ago or more apart.
 */
export function groupLocalTaskPendingDrafts<T extends Entry>(
  open: readonly T[],
  closed: readonly T[],
  now: number
): LocalTaskPendingDraftGroups<T> {
  const groups: LocalTaskPendingDraftGroups<T> = {
    open: open.filter((entry) => isLocalTaskOpenPendingDraft(entry.row)),
    closed: [],
    archived: []
  }
  for (const entry of closed) {
    const closedAt = entry.row.closedAt ?? now
    const group = now - closedAt >= ARCHIVE_AFTER_MS ? groups.archived : groups.closed
    group.push(entry)
  }
  groups.open.sort((left, right) => right.row.updatedAt - left.row.updatedAt)
  const byClosed = (left: T, right: T): number =>
    (right.row.closedAt ?? 0) - (left.row.closedAt ?? 0)
  groups.closed.sort(byClosed)
  groups.archived.sort(byClosed)
  return groups
}

export function countLocalTaskPendingDrafts(
  recommendations: readonly LocalTaskRecommendation[],
  closedDrafts: readonly LocalTaskRecommendation[]
): number {
  return closedDrafts.length + recommendations.filter(isLocalTaskOpenPendingDraft).length
}

/** The Codex home a session file sits in: the folder above its `sessions` directory. */
export function codexHomeOf(transcriptPath: string | null | undefined): string | null {
  const at = transcriptPath ? transcriptPath.search(/[\\/](?:archived_)?sessions[\\/]/) : -1
  return transcriptPath && at > 0 ? transcriptPath.slice(0, at) : null
}

/** Whether an ended session can be resumed at all: a terminal agent that recorded its own id. */
export function isLocalTaskDraftSessionResumable(row: LocalTaskRecommendation): boolean {
  return (
    row.session.surface === 'terminal' &&
    Boolean(row.providerSessionId) &&
    isAiVaultAgent(row.agent)
  )
}
