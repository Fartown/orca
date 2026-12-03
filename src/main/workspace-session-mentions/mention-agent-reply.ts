import type { RpcContext } from '../runtime/rpc/core'
import { exposeMessage } from '../runtime/rpc/methods/orchestration/messaging/mailbox-message-receipt'
import { attachMutationReplayNudge } from '../runtime/rpc/orchestration/mutations/orchestration-mutation-receipt'
import { replyParties, storeMention } from './mention-mailbox'
import { requireLivePair } from './workspace-mention-methods'

export function replyToWorkspaceMention(
  ctx: RpcContext,
  params: { id: string; body: string; from?: string; on?: string }
) {
  const db = ctx.runtime.getOrchestrationDb()
  const { source, target, original } = replyParties(ctx.runtime, db, params.id)
  const caller = ctx.orchestrationCaller
  const terminal =
    source.generation &&
    ctx.runtime.verifyOrchestrationCompatibilityCaller(ctx.orchestrationCompatibilityEvidence, {
      currentRuntimeLaunchSufficient: true,
      workspaceMentionReply: true
    })
  const owns = source.generation
    ? terminal &&
      terminal.processIncarnation === source.generation &&
      terminal.terminalHandle === source.address &&
      terminal.paneKey === source.paneKey
    : caller &&
      caller.kind !== 'peer' &&
      caller.orcaSessionId === source.sessionId &&
      caller.workspaceId === source.worktreeId
  if (!owns || params.on !== undefined || (params.from && params.from !== source.address)) {
    throw new Error('workspace_mention_source_changed')
  }
  requireLivePair(ctx, source, target)
  const { message } = storeMention(db, {
    source,
    target,
    original,
    body: params.body,
    requestId: null,
    actionHash: '',
    onStored: (row) =>
      ctx.recordMutationReceipt?.(
        attachMutationReplayNudge(
          { message: exposeMessage(row) },
          { kind: 'messages', targets: [{ to: row.to_handle, type: row.type }] }
        )
      )
  })
  ctx.runtime.notifyWorkspaceMentionsChanged(source.worktreeId)
  ctx.runtime.notifyMessageArrived(message.to_handle, message.type)
  return { message: exposeMessage(message) }
}
