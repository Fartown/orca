import { createContext, useMemo, type ReactNode } from 'react'
import { sessionTabPaneKey } from '../../../src/shared/remote-runtime/session-graph/session-tab-pane-key'
import {
  WORKSPACE_SESSION_MENTIONS_CAPABILITY,
  type MentionSource
} from '../../../src/shared/workspace-session-mentions/contracts'
import type { MobileSessionTab } from '../session/tabs/mobile-session-tabs'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { useRouteCapability } from '../worktree/execution-hosts/use-route-capability'

export type MentionHost = {
  client: RpcClient | null
  source: MentionSource
  connected: boolean
  supported: boolean
}
export const MobileMentionHostContext = createContext<MentionHost | null>(null)

export function MobileMentionHost({
  client,
  worktreeId,
  tab,
  connected,
  children
}: {
  client: RpcClient | null
  worktreeId: string
  tab: MobileSessionTab | null
  connected: boolean
  children: ReactNode
}) {
  const supported = useRouteCapability(WORKSPACE_SESSION_MENTIONS_CAPABILITY)
  const paneKey = sessionTabPaneKey(tab)
  const sessionId =
    tab?.type === 'agent-session'
      ? tab.sessionId
      : tab?.type === 'terminal'
        ? (tab.agentStatus?.orcaSessionId ?? undefined)
        : undefined
  const terminal = tab?.type === 'terminal' ? (tab.terminal ?? undefined) : undefined
  const host = useMemo(
    () =>
      sessionId || terminal || paneKey
        ? { client, source: { worktreeId, paneKey, sessionId, terminal }, connected, supported }
        : null,
    [client, worktreeId, paneKey, sessionId, terminal, connected, supported]
  )
  return <MobileMentionHostContext value={host}>{children}</MobileMentionHostContext>
}
