// Opens the session an `orca_session_id:` link names, on the host that runs it.
import * as z from 'zod'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../src/shared/execution-host/execution-host'
import {
  structuredSessionOpenFailure,
  type StructuredSessionOpenFailure
} from '../../../src/shared/agent-session/view/open-structured-agent-session'
import { chatPaneKey } from '../../../src/shared/agent-session/view/structured-agent-session-projection'
import type { SessionLink } from '../../../src/shared/session-status-bot-wake/session-link'
import { botGroupRouteHref } from '../bots/bot-group-room-host'
import type { MobileGroupRoomTarget } from '../session/native-chat/agent-session/mobile-group-member-room'
import { mobileStructuredSessionOpenMessage } from '../session/native-chat/agent-session/mobile-structured-session-open-message'
import { openMobileStructuredSession } from '../session/native-chat/agent-session/open-mobile-structured-session'
import type { MobileSessionRouteParams } from '../session/mobile-session-route'
import { openMobileAgentMessageTerminal } from '../session/tabs/mobile-agent-message-terminal'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'
import { scopeRpcClientToExecutionHost } from '../worktree/execution-hosts/execution-host-scoped-rpc-client'

const sessionLinkAgentShow = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'sessionLink.open:agent.show',
    method: 'agent.show',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'session-link',
      z.object({
        kind: z.string(),
        places: z.array(z.looseObject({ worktreeId: z.string(), paneKey: z.string() }))
      })
    )
  })
)

export type MobileSessionLinkScope = {
  /** The client of the workspace showing the link; a server workspace's client already targets its server. */
  client: RpcClient | null
  hostId: string
  executionHost: ExecutionHostId | undefined
  open: (params: MobileSessionRouteParams) => void
  openRoom: (href: string) => void
  showToast: (message: string, duration?: number) => void
}

type Place = { worktreeId: string; paneKey: string }

async function locateSession(
  client: RpcClient,
  address: string
): Promise<Place | MobileGroupRoomTarget | { failure: StructuredSessionOpenFailure }> {
  const deadline = Date.now() + 15_000
  const current = (): boolean => client.getState() === 'connected' && Date.now() < deadline
  // A terminal agent's pane comes from its host; the party lookup below only knows chats.
  const reply = await sessionLinkAgentShow
    .request(client, { id: address }, { timeoutMs: 5_000, failWhenDisconnected: true })
    .catch(() => null)
  // Out of contact with the session's host: the chat lookup would call a terminal session gone.
  if (reply && !reply.ok && reply.error.code === 'remote_runtime_unavailable') {
    return { failure: { reason: 'unreachable', beforeEffects: true } }
  }
  const shown = reply?.ok ? sessionLinkAgentShow.interpret(reply) : null
  const pane = shown?.kind === 'terminal' ? shown.places.find((place) => place.paneKey) : undefined
  if (pane?.worktreeId) {
    return { worktreeId: pane.worktreeId, paneKey: pane.paneKey }
  }
  const result = await openMobileStructuredSession({
    client,
    current,
    source: {
      kind: 'sender',
      party: { address, terminalHandle: null, orcaSessionId: null },
      messageIds: []
    }
  })
  switch (result.kind) {
    case 'opened':
      return {
        worktreeId: result.target.worktreeId,
        paneKey: chatPaneKey(result.target.sessionId)
      }
    case 'room':
      return result
    case 'terminal':
      return openMobileAgentMessageTerminal(client, result.handle, current, deadline)
    case 'failed':
      return { failure: result.failure }
    case 'superseded':
      return { failure: { reason: 'unreachable', beforeEffects: true } }
  }
}

export async function openMobileSessionLink(
  link: SessionLink,
  scope: MobileSessionLinkScope
): Promise<void> {
  const fail = ({ reason, surface, workspaceKind }: StructuredSessionOpenFailure): void =>
    scope.showToast(
      mobileStructuredSessionOpenMessage(reason, undefined, surface, workspaceKind),
      3000
    )
  const here =
    scope.executionHost && scope.executionHost !== LOCAL_EXECUTION_HOST_ID
      ? scope.executionHost
      : undefined
  const named = link.environment === null ? here : toRuntimeExecutionHostId(link.environment)
  // Another server is reachable only through the paired desktop, as a bot's worker on one is.
  if (here && named !== here) {
    fail({ reason: 'unknown', beforeEffects: true })
    return
  }
  if (!scope.client || scope.client.getState() !== 'connected') {
    fail({ reason: 'unreachable', beforeEffects: true })
    return
  }
  const client =
    named && named !== here ? scopeRpcClientToExecutionHost(scope.client, named) : scope.client
  const found = await locateSession(client, link.address).catch((error) => ({
    failure: structuredSessionOpenFailure(error)
  }))
  if ('failure' in found) {
    fail(found.failure)
    return
  }
  if ('groupId' in found) {
    scope.openRoom(botGroupRouteHref(scope.hostId, found.groupId, named, found.threadId))
    return
  }
  scope.open({
    hostId: scope.hostId,
    worktreeId: found.worktreeId,
    paneKey: found.paneKey,
    ...(named ? { executionHost: named } : {})
  })
}
