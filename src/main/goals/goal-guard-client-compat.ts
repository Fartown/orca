// Remove when every supported client reads a TRAE guard (GOAL_TRAE_GUARD_CLIENT_CAPABILITY).
// An older client parses guard names against claude|codex, so one TRAE draft or revision fails its
// whole draft list or version history; such a client is not sent the records that name one.
import type { GoalRpcResults } from '../../shared/goals/goal-control-contract'
import type {
  GoalEditorDraftRecord,
  GoalEditorDraftSummary
} from '../../shared/goals/goal-editor-draft-contract'
import {
  GOAL_TRAE_GUARD_CLIENT_CAPABILITY,
  LEGACY_GOAL_GUARD_AGENTS
} from '../../shared/goals/goal-guard-agents'
import type { RpcContext } from '../runtime/rpc/core'

type GoalReader = Pick<RpcContext, 'clientKind' | 'clientCapabilities'>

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

export function goalEditorDraftAdmissionFor(
  ctx: GoalReader
): ((record: GoalEditorDraftRecord, item: GoalEditorDraftSummary) => boolean) | undefined {
  return readsEveryGuard(ctx)
    ? undefined
    : (record, item) =>
        [record.fields.judge, record.generation?.request?.judge, item.generation?.judge].every(
          legacyReadable
        )
}

export function goalVersionsForClient(
  result: GoalRpcResults['goals.versions'],
  ctx: GoalReader
): GoalRpcResults['goals.versions'] {
  return readsEveryGuard(ctx)
    ? result
    : { items: result.items.filter((revision) => legacyReadable(revision.spec.judge)) }
}
