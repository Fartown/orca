import { collectLayoutLeafIdsInOrder } from '../../../shared/workspace-layout/terminal-topology/terminal-pane-tree'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import { normalizeExecutionHostConnectionId } from '../../../shared/session-names/runtime-host-connection-owner'
import type {
  TerminalPaneLayoutNode,
  TerminalTab
} from '../../../shared/workspace-layout/terminal-tab-types'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import type { AppState } from '../store/types'
import type { AiVaultTitleRequest } from '../lib/agent-session/history/title-sync/ai-vault-tab-title-requests'
import type { AgentType } from '../../../shared/agent-status/contracts/agent-status-types'

export function sessionNamePaneTerminal(state: AppState, tab: TerminalTab, paneKey: string) {
  const layout = state.terminalLayoutsByTabId[tab.id]
  const leaf = parsePaneKey(paneKey)?.leafId
  const ownedPty = leaf ? layout?.ptyIdsByLeafId?.[leaf] : undefined
  return {
    ptyId: ownedPty ?? (layout?.root?.type === 'split' ? null : tab.ptyId),
    terminalGeneration: tab.generation ?? 0
  }
}

export function sessionNamePaneMatchesConnection(
  host: ExecutionHostId,
  connectionId: string | null | undefined,
  repoConnectionId: string | null | undefined
): boolean {
  return (
    repoConnectionId === undefined ||
    normalizeExecutionHostConnectionId(host, connectionId) ===
      normalizeExecutionHostConnectionId(host, repoConnectionId)
  )
}

const layoutLeafIdsCache = new WeakMap<TerminalPaneLayoutNode, ReadonlySet<string>>()

export function getLayoutLeafIds(
  root: TerminalPaneLayoutNode | null | undefined
): ReadonlySet<string> | undefined {
  if (!root) {
    return undefined
  }
  let leafIds = layoutLeafIdsCache.get(root)
  if (!leafIds) {
    leafIds = new Set(collectLayoutLeafIdsInOrder(root))
    layoutLeafIdsCache.set(root, leafIds)
  }
  return leafIds
}

export function sessionNamePaneWasReplaced(
  state: AppState,
  request: Pick<AiVaultTitleRequest, 'tabId' | 'paneKey' | 'providerSession'> & {
    agent: AgentType
  },
  requireFocusedPane = true
): boolean {
  const layout = state.terminalLayoutsByTabId[request.tabId]
  const leaf = request.paneKey && parsePaneKey(request.paneKey)?.leafId
  if (
    requireFocusedPane &&
    layout?.activeLeafId &&
    request.paneKey !== `${request.tabId}:${layout.activeLeafId}`
  ) {
    return true
  }
  if (layout?.root && leaf && !getLayoutLeafIds(layout.root)?.has(leaf)) {
    return true
  }
  const live = request.paneKey && state.agentStatusByPaneKey.get(request.paneKey)
  return Boolean(
    live &&
    live.agentType &&
    live.agentType !== 'unknown' &&
    live.providerSession?.id &&
    (live.agentType !== request.agent || live.providerSession.id !== request.providerSession.id)
  )
}

export function sessionNamePaneIsAmbiguous(state: AppState, tabId: string): boolean {
  const layout = state.terminalLayoutsByTabId[tabId]
  return layout?.root?.type === 'split' && !layout.activeLeafId
}
