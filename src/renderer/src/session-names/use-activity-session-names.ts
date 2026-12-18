import { useCallback, useMemo } from 'react'
import { useAppStore } from '../store'
import { useShallow } from '../store/shallow'
import { useAppStoreFields } from '../store/use-app-store-keys'
import type {
  ActivityEvent,
  ActivityLiveAgentSnapshot
} from '../components/activity/threads/activity-thread-types'
import {
  buildActivityTabHostIndex,
  resolveActivityExecutionHostId
} from '../components/activity/events/activity-event-builder-context'
import { resolveAgentRowPaneLiveTitle } from '../components/dashboard/rows/agent-row-pane-live-title'
import { canonicalSessionTitleKey, getCanonicalSessionTitle } from '../lib/canonical-session-titles'
import { isAiVaultTitleAgent } from '../../../shared/ai-vault/contracts/ai-vault-session-title'
import {
  getConnectionExecutionHostId,
  getWorktreeExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { normalizeExecutionHostConnectionId } from '../../../shared/session-names/runtime-host-connection-owner'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import { livePaneNameSessionId, sessionNameSlotForPane } from './live-pane-name-session'
import { getActivitySessionName } from './activity-session-name'
import { useSessionNameIndex } from './session-name-subscriptions'
import { sessionNameStore, type SessionNameRequest } from './session-name-store'

export type ActivitySessionNameTarget = ActivityEvent | ActivityLiveAgentSnapshot

export function useActivitySessionNames(
  events: ActivityEvent[],
  live: Record<string, ActivityLiveAgentSnapshot>
) {
  const state = useAppStoreFields(
    [
      'terminalLayoutsByTabId',
      'runtimePaneTitlesByTabId',
      'unifiedTabsByWorktree',
      'agentStatusByPaneKey',
      'agentConversationsByPaneKey',
      'sleepingAgentSessionsByPaneKey',
      'settings'
    ],
    useShallow((s) => ({
      layouts: s.terminalLayoutsByTabId,
      paneTitles: s.runtimePaneTitlesByTabId,
      tabs: s.unifiedTabsByWorktree,
      status: s.agentStatusByPaneKey,
      conversations: s.agentConversationsByPaneKey,
      sleeping: s.sleepingAgentSessionsByPaneKey,
      generated: s.settings?.tabAutoGenerateTitle === true
    }))
  )
  const hostIndex = useMemo(() => buildActivityTabHostIndex(state.tabs), [state.tabs])
  const chatTabIds = useMemo(
    () =>
      new Set(
        Object.values(state.tabs ?? {}).flatMap((tabs) =>
          tabs.filter((tab) => tab.contentType === 'agent-session').map((tab) => tab.id)
        )
      ),
    [state.tabs]
  )
  const hostFor = useCallback(
    (target: ActivitySessionNameTarget) => {
      const leafId = parsePaneKey(target.entry.paneKey)?.leafId
      const ptyId =
        (leafId ? state.layouts[target.tab.id]?.ptyIdsByLeafId?.[leafId] : undefined) ??
        target.tab.ptyId
      const worktreeHost = getWorktreeExecutionHostId(target.worktree, target.repo ?? undefined)
      const resolved = resolveActivityExecutionHostId(
        { worktreeId: target.worktree.id, tab: target.tab },
        target.entry,
        ptyId,
        hostIndex
      )
      if (
        worktreeHost.startsWith('runtime:') &&
        normalizeExecutionHostConnectionId(worktreeHost, target.entry.connectionId) === null &&
        (resolved === 'local' ||
          resolved === getConnectionExecutionHostId(target.entry.connectionId))
      ) {
        return worktreeHost
      }
      return resolved ?? worktreeHost
    },
    [hostIndex, state.layouts]
  )
  const requests = useMemo(() => {
    const unique = new Map<string, SessionNameRequest>()
    for (const target of [...events, ...Object.values(live)]) {
      const agent = target.entry.agentType
      const session = target.entry.providerSession
      if (!agent || !session?.id || !isAiVaultTitleAgent(agent)) {
        continue
      }
      if (
        target.tab.sessionTitleFromHost &&
        sessionNameSlotForPane(target.tab, agent, session.id)
      ) {
        continue
      }
      const executionHostId = hostFor(target)
      unique.set(canonicalSessionTitleKey(executionHostId, agent, session.id), {
        executionHostId,
        agent,
        sessionId: session.id,
        ...(session.transcriptPath ? { transcriptPath: session.transcriptPath } : {})
      })
    }
    return [...unique.values()]
  }, [events, live, hostFor])
  const names = useSessionNameIndex(requests)
  return useCallback(
    (target: ActivitySessionNameTarget) => {
      const { entry } = target
      const isChatTab = chatTabIds.has(target.tab.id)
      const tab = isChatTab
        ? target.tab
        : (useAppStore
            .getState()
            .tabsByWorktree[target.worktree.id]?.find((item) => item.id === target.tab.id) ??
          target.tab)
      const agent = entry.agentType
      const host = hostFor(target)
      const current = state.status.get(entry.paneKey)
      const isCurrent =
        current && current.agentType === agent && current.stateStartedAt === entry.stateStartedAt
      const currentId = isCurrent
        ? livePaneNameSessionId(useAppStore.getState(), current, host, tab)
        : undefined
      const sessionId =
        entry.providerSession?.id ??
        (!('id' in target) && !entry.sessionBoundary ? currentId : undefined)
      const hostNamed = tab.sessionTitleFromHost && sessionNameSlotForPane(tab, agent, sessionId)
      const key =
        !hostNamed && agent && sessionId ? canonicalSessionTitleKey(host, agent, sessionId) : null
      const record = key ? sessionNameStore.getSnapshot().get(key) : undefined
      const pane = parsePaneKey(entry.paneKey)
      const layout = state.layouts[tab.id]
      const sleeping = state.sleeping?.[entry.paneKey]
      const ownsSession = sessionId
        ? current
          ? current.agentType === agent && (current.providerSession?.id ?? currentId) === sessionId
          : Boolean(
              agent &&
              ((sleeping?.agent === agent && sleeping.providerSession?.id === sessionId) ||
                (tab.aiVaultTitle?.agent === agent && tab.aiVaultTitle.sessionId === sessionId))
            )
        : Boolean(
            current &&
            current.agentType === agent &&
            !current.providerSession?.id &&
            current.stateStartedAt === entry.stateStartedAt
          )
      const isSinglePaneContainer =
        layout?.root?.type !== 'split' && (!layout?.root || layout.root.leafId === pane?.leafId)
      // A native chat tab holds exactly one session, so its label names that session.
      const ownsContainer = isChatTab || (ownsSession && isSinglePaneContainer)
      const paneLiveTitle = ownsSession
        ? resolveAgentRowPaneLiveTitle(layout, state.paneTitles[tab.id], pane?.leafId, undefined)
        : null
      // A native chat's projected customTitle is its host-saved name, the one its tab shows.
      const chatSavedName = isChatTab ? tab.customTitle : null
      // The confirmed index already ranks shared manual names; a tab-level one still outranks it.
      const tabManualName = ownsContainer ? tab.customTitle?.trim() : undefined
      const confirmedName =
        !tabManualName && key && record?.providerName?.kind === 'named' ? names.get(key) : undefined
      if (confirmedName) {
        return confirmedName
      }
      return getActivitySessionName(entry, tab, state.generated, {
        sessionId,
        record,
        manualTitle:
          (!hostNamed && agent && sessionId
            ? getCanonicalSessionTitle(host, agent, sessionId)
            : undefined) ??
          chatSavedName ??
          undefined,
        ownsContainer,
        paneLiveTitle
      })
      // Public name changes are independent of Activity status/tab writes.
    },
    [state, hostFor, names, chatTabIds]
  )
}
