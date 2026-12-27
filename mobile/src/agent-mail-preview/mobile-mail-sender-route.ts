import { peerMailSenderParty } from '../../../src/shared/agent-mail-preview/peer-mail-sender'
import type { AgentMessageSender } from '../../../src/shared/agent-session/journal/agent-session-message-source'
import { readConnectionStatusProbe } from '../transport/connection/runtime-status-probe'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { relaysToServers } from '../worktree/execution-hosts/execution-host-scoped-rpc-client'
import { relayHostsFeed } from '../worktree/execution-hosts/relay-hosts-feed'
import { serverRouteRpcClient } from '../worktree/execution-hosts/server-route-rpc-client'

export type MobileMailSenderRoute = { hostId: string; executionHost?: `runtime:${string}` }
type ClientRoute = MobileMailSenderRoute & { client: RpcClient }

function connectedRoute(
  clients: readonly { hostId: string; client: RpcClient }[],
  installationId: string
): ClientRoute | null {
  const direct: ClientRoute[] = []
  const relayed: ClientRoute[] = []
  for (const { hostId, client } of clients) {
    const status = readConnectionStatusProbe(client)
    if (!status) {
      continue
    }
    if (status.hostDescriptor?.installationId === installationId) {
      direct.push({ hostId, client })
    } else if (relaysToServers(client, status.capabilities ?? [])) {
      for (const host of relayHostsFeed(client).getAllSnapshot() ?? []) {
        if (host.relay === 'ready' && host.installationId === installationId) {
          relayed.push({
            hostId,
            executionHost: host.hostId,
            client: serverRouteRpcClient(client, host.hostId)
          })
        }
      }
    }
  }
  const routes = direct.length ? direct : relayed
  return routes.length === 1 ? routes[0] : null
}

export function mobileMailSenderRoute(
  sender: AgentMessageSender,
  receiver: RpcClient,
  getClients: () => { hostId: string; client: RpcClient }[]
) {
  const party = peerMailSenderParty(sender)
  const installationId = sender.peerHostId
  if (!party || !installationId) {
    return null
  }
  const route = connectedRoute(getClients(), installationId)
  if (!route || route.client === receiver) {
    return null
  }
  const generation = route.client.getGeneration?.()
  return {
    ...route,
    party,
    current: () => {
      const live = connectedRoute(getClients(), installationId)
      return (
        live?.client === route.client &&
        live.hostId === route.hostId &&
        route.client.getGeneration?.() === generation
      )
    }
  }
}
