import {
  mentionReadParams,
  mentionHistoryParams,
  mentionSubmitParams,
  type MentionReceipt,
  type MentionSource
} from '../../shared/workspace-session-mentions/contracts'
import {
  MENTION_OPEN_VIEW,
  MENTION_CLOSE_VIEW,
  requireMentionView,
  requireMentionViewWorkspace
} from './mention-view'
import { defineMethod, type RpcContext } from '../runtime/rpc/core'
import {
  currentMentionParty,
  findMentionParty,
  openMentionParties,
  partyBinding,
  type MentionParty
} from './mention-parties'
import {
  existingMention,
  mentionActionHash,
  mentionHistory,
  readSignedMention,
  replyParties,
  signMention,
  storeMention
} from './mention-mailbox'

async function prepareContext(
  ctx: RpcContext,
  source: MentionSource & { viewId: string }
): Promise<void> {
  requireMentionViewWorkspace(ctx, source.viewId, source.worktreeId)
  // Terminal mail remains available on hosts without a structured provider.
  await ctx.runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
}

function requireSource(ctx: RpcContext, locator: MentionSource & { viewId: string }) {
  const party = findMentionParty(ctx.runtime, locator)
  if (!party) {
    throw new Error('workspace_mention_source_changed')
  }
  requireMentionView(ctx, locator.viewId, party)
  return party
}

export function requireLivePair(ctx: RpcContext, source: MentionParty, target: MentionParty): void {
  if (
    ctx.connectionSignal?.aborted ||
    !currentMentionParty(ctx.runtime, source) ||
    !currentMentionParty(ctx.runtime, target) ||
    source.host !== target.host ||
    source.worktreeId !== target.worktreeId ||
    source.sessionId === target.sessionId
  ) {
    throw new Error('workspace_mention_recipient_changed')
  }
}

export const WORKSPACE_MENTION_METHODS = [
  MENTION_OPEN_VIEW,
  MENTION_CLOSE_VIEW,
  defineMethod({
    name: 'workspaceMentions.list',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: mentionReadParams,
    handler: async ({ source }, ctx) => {
      await prepareContext(ctx, source)
      const parties = await openMentionParties(ctx.runtime, source.worktreeId)
      const current = requireSource(ctx, source)
      const sender =
        parties.find((party) => partyBinding(party) === partyBinding(current)) ?? current
      const db = ctx.runtime.getOrchestrationDb()
      return {
        candidates: parties
          .filter((target) => target.host === sender.host && target.sessionId !== sender.sessionId)
          .map((target) => ({
            recipientRef: signMention(db, sender, target),
            title: target.title,
            agent: target.agent,
            state: target.state,
            paneKey: target.paneKey,
            sessionId: target.sessionId,
            updatedAt: target.updatedAt
          }))
      }
    }
  }),
  defineMethod({
    name: 'workspaceMentions.history',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: mentionHistoryParams,
    handler: async ({ source, before, requestId, expectedBody }, ctx) => {
      await prepareContext(ctx, source)
      return mentionHistory(
        ctx.runtime.getOrchestrationDb(),
        requireSource(ctx, source),
        before,
        requestId,
        expectedBody
      )
    }
  }),
  defineMethod({
    name: 'workspaceMentions.submit',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: mentionSubmitParams,
    handler: async ({ source, action, requestId }, ctx): Promise<MentionReceipt> => {
      await prepareContext(ctx, source)
      const sender = requireSource(ctx, source)
      const db = ctx.runtime.getOrchestrationDb()
      const actionHash = mentionActionHash(action)
      const stored = existingMention(db, sender, requestId, actionHash)
      if (stored) {
        return { messageId: stored.id, threadId: stored.thread_id ?? stored.id, state: 'stored' }
      }
      const reply =
        action.kind === 'reply' ? replyParties(ctx.runtime, db, action.messageId) : undefined
      const [from, to] =
        action.kind === 'send'
          ? readSignedMention(
              db,
              action.recipientRef,
              sender,
              await openMentionParties(ctx.runtime, sender.worktreeId)
            )
          : [reply!.source, reply!.target]
      if (partyBinding(sender) !== partyBinding(from)) {
        throw new Error('workspace_mention_source_changed')
      }
      requireMentionView(ctx, source.viewId, sender)
      requireLivePair(ctx, from, to)
      const { message, inserted } = storeMention(db, {
        source: from,
        target: to,
        original: reply?.original,
        body: action.body,
        requestId,
        actionHash
      })
      if (inserted) {
        ctx.runtime.notifyWorkspaceMentionsChanged(sender.worktreeId)
        ctx.runtime.notifyMessageArrived(message.to_handle, message.type)
      }
      return { messageId: message.id, threadId: message.thread_id ?? message.id, state: 'stored' }
    }
  })
]
