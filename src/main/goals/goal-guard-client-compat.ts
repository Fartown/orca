// Remove when every supported client reads a TRAE guard (GOAL_TRAE_GUARD_CLIENT_CAPABILITY).
// An older client parses guard names against claude|codex, so one TRAE draft or revision fails its
// whole draft list or version history, and a TRAE goal or draft it opens fails to parse. Such a
// client is not sent the records that name one; asked for one by id, it gets an upgrade notice.
import type { GoalDetail, GoalRpcResults } from '../../shared/goals/goal-control-contract'
import type {
  GoalEditorDraftRecord,
  GoalEditorDraftSummary
} from '../../shared/goals/goal-editor-draft-contract'
import {
  GOAL_TRAE_GUARD_CLIENT_CAPABILITY,
  LEGACY_GOAL_GUARD_AGENTS
} from '../../shared/goals/goal-guard-agents'
import type { GoalRecord } from '../../shared/goals/goal-store-records'
import { InvalidArgumentError, type RpcContext } from '../runtime/rpc/core'

type GoalReader = Pick<RpcContext, 'clientKind' | 'clientCapabilities'>

const TRAE_GUARD_UPGRADE_NOTICE = 'Update Orca to view goals guarded by TRAE.'

function readsEveryGuard(ctx: GoalReader): boolean {
  // An in-process or local-socket caller is this build; only a negotiated client can predate it.
  return (
    ctx.clientKind === undefined ||
    ctx.clientCapabilities?.includes(GOAL_TRAE_GUARD_CLIENT_CAPABILITY) === true
  )
}

function legacyReadable(judge: string | undefined): boolean {
  return (
    judge === undefined || judge === 'none' || LEGACY_GOAL_GUARD_AGENTS.some((a) => a === judge)
  )
}

function legacyReadableDraft(record: GoalEditorDraftRecord): boolean {
  return [record.fields.judge, record.generation?.request?.judge].every(legacyReadable)
}

export function goalEditorDraftAdmissionFor(
  ctx: GoalReader
): ((record: GoalEditorDraftRecord, item: GoalEditorDraftSummary) => boolean) | undefined {
  return readsEveryGuard(ctx)
    ? undefined
    : (record, item) => legacyReadableDraft(record) && legacyReadable(item.generation?.judge)
}

export const admitAll = (_record: GoalRecord): boolean => true

/** Summaries carry no guard, so the host decides by each goal's record before projecting it. */
export function goalRecordAdmissionFor(
  ctx: GoalReader
): ((record: GoalRecord) => boolean) | undefined {
  return readsEveryGuard(ctx) ? undefined : (record) => legacyReadable(record.spec.judge)
}

export function goalDetailForClient(
  detail: GoalRpcResults['goals.get'],
  ctx: GoalReader
): GoalDetail | null {
  if (detail && !readsEveryGuard(ctx) && !legacyReadable(detail.spec.judge)) {
    throw new InvalidArgumentError(TRAE_GUARD_UPGRADE_NOTICE)
  }
  return detail
}

export function goalEditorDraftForClient(
  record: GoalRpcResults['goals.getEditorDraft'],
  ctx: GoalReader
): GoalEditorDraftRecord | null {
  if (record && !readsEveryGuard(ctx) && !legacyReadableDraft(record)) {
    throw new InvalidArgumentError(TRAE_GUARD_UPGRADE_NOTICE)
  }
  return record
}

export function goalVersionsForClient(
  result: GoalRpcResults['goals.versions'],
  ctx: GoalReader
): GoalRpcResults['goals.versions'] {
  return readsEveryGuard(ctx)
    ? result
    : { items: result.items.filter((revision) => legacyReadable(revision.spec.judge)) }
}
