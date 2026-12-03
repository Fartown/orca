import { randomUUID } from 'node:crypto'
import {
  mentionOpenViewParams,
  mentionCloseViewParams
} from '../../shared/workspace-session-mentions/contracts'
import { makePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import { isAgentRpcCaller } from '../runtime/rpc/callers/rpc-caller-identity'
import { defineMethod, defineStreamingMethod, type RpcContext } from '../runtime/rpc/core'
import { projectSessionTabsForClient } from '../runtime/rpc/methods/session-tabs/session-tabs-client-projection'
import { findMentionParty, partyBinding, type MentionParty } from './mention-parties'
import {
  structuredAgentSessionPaneKey,
  structuredAgentSessionTabId
} from '../../shared/agent-session/view/structured-agent-session-projection'

type MentionView = { owner: string; source: string; worktreeId: string }
const views = new WeakMap<RpcContext['runtime'], Map<string, MentionView>>()

function viewOwner(ctx: RpcContext): string {
  const caller = ctx.caller
  if (!caller || isAgentRpcCaller(caller) || ctx.plugin) {
    throw new Error('workspace_mention_person_required')
  }
  if (caller.kind === 'desktop' && ctx.connectionId) {
    return `window:${ctx.connectionId}`
  }
  if (caller.kind === 'paired-device' && ctx.pairedDeviceId === caller.deviceId) {
    // Paired desktops use separate sockets for a stream and a one-shot RPC.
    return `device:${caller.deviceId}`
  }
  throw new Error('workspace_mention_person_required')
}

export function requireMentionViewWorkspace(ctx: RpcContext, id: string, worktreeId: string): void {
  const view = views.get(ctx.runtime)?.get(id)
  if (!view || view.owner !== viewOwner(ctx) || view.worktreeId !== worktreeId) {
    throw new Error('workspace_mention_source_changed')
  }
}

export function requireMentionView(ctx: RpcContext, id: string, party: MentionParty): void {
  const view = views.get(ctx.runtime)?.get(id)
  if (!view || view.owner !== viewOwner(ctx) || view.source !== partyBinding(party)) {
    throw new Error('workspace_mention_source_changed')
  }
}

function subscriptionKey(ctx: RpcContext, requestId: string): string {
  return JSON.stringify(['workspaceMentions.openView', ctx.connectionId, requestId])
}

export const MENTION_CLOSE_VIEW = defineMethod({
  name: 'workspaceMentions.closeView',
  permission: 'workspace',
  params: mentionCloseViewParams,
  handler: ({ subscriptionId }, ctx) => {
    viewOwner(ctx)
    ctx.runtime.cleanupSubscription(subscriptionKey(ctx, subscriptionId))
    return { unsubscribed: true }
  }
})

export const MENTION_OPEN_VIEW = defineStreamingMethod({
  name: 'workspaceMentions.openView',
  permission: 'workspace',
  params: mentionOpenViewParams,
  handler: async ({ source }, ctx, emit) => {
    const owner = viewOwner(ctx)
    const viewId = randomUUID()
    const open = views.get(ctx.runtime) ?? new Map<string, MentionView>()
    views.set(ctx.runtime, open)
    const id = subscriptionKey(ctx, ctx.requestId ?? viewId)
    const stopped = Promise.withResolvers<void>()
    let closed = false
    const registration = ctx.runtime.registerOwnedSubscriptionCleanup(
      id,
      () => {
        closed = true
        open.delete(viewId)
        ctx.signal?.removeEventListener('abort', release)
        stopped.resolve()
        emit({ type: 'end' })
      },
      ctx.connectionId
    )
    function release(): void {
      registration.releaseIfCurrent()
    }
    ctx.signal?.addEventListener('abort', release, { once: true })
    try {
      if (ctx.signal?.aborted) {
        return
      }
      await ctx.runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
      const inventory = await ctx.runtime.listMobileSessionTabs(
        `id:${source.worktreeId}`,
        ctx.pairedDeviceId,
        { includeAgentSenders: false }
      )
      const party = findMentionParty(ctx.runtime, source)
      const visible = projectSessionTabsForClient(
        inventory,
        ctx.clientKind,
        ctx.clientCapabilities,
        ctx.runtime
      )
      const shown =
        party &&
        visible.tabs.some((tab) =>
          tab.type === 'terminal'
            ? party.generation !== null &&
              party.paneKey === makePaneKey(tab.parentTabId, tab.leafId)
            : tab.type === 'agent-session' &&
              party.generation === null &&
              party.paneKey ===
                structuredAgentSessionPaneKey(
                  structuredAgentSessionTabId(tab.sessionId),
                  tab.sessionId
                )
        )
      if (closed || ctx.signal?.aborted) {
        return
      }
      if (!party || !shown) {
        throw new Error('workspace_mention_source_changed')
      }
      open.set(viewId, { owner, source: partyBinding(party), worktreeId: party.worktreeId })
      emit({ viewId })
      await stopped.promise
    } finally {
      release()
    }
  }
})
