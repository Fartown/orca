import {
  useAppStoreEntry,
  useAppStoreFields,
  useAppStoreFieldsWhen,
  useAppStoreKeyWhen
} from '@/store/use-app-store-keys'
import {
  useLivePaneTitlesValue,
  useLiveTerminalTabTitle
} from '@/store/keyed-subscriptions/use-keyed-store-hooks'
import { getAgentRowConversationName } from '../../../../../shared/agent-status/presentation/agent-row-conversation-name'
import { mintAgentSessionFallbackTitle } from '../../../../../shared/agent-session-fallback-title'
import { parsePaneKey } from '../../../../../shared/workspace-layout/stable-pane-id'
import { isTuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent-config'
import { structuredChatDisplayName } from '../../../../../shared/agent-session/view/structured-chat-row-name'
import { resolveAgentRowPaneLiveTitle } from './agent-row-pane-live-title'
import { useCanonicalSessionTitle } from '@/lib/canonical-session-titles'
import { useSessionNameRecord } from '@/session-names/session-name-subscriptions'
import { isAiVaultTitleAgent } from '../../../../../shared/ai-vault/contracts/ai-vault-session-title'
import { projectSessionNameSlot } from '../../../../../shared/session-names/session-name-slot'
import { getExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { workspaceTabById } from '@/lib/agent-session/tab-identity/structured-chat-tab-index'
import { useStructuredChatTabNaming } from '@/runtime/native-chat/naming/structured-conversation-name'
import {
  livePaneNameSessionId,
  livePaneNameSessionKeys,
  sessionNameSlotForPane
} from '@/session-names/live-pane-name-session'
import type { AppState } from '@/store/types'
import type { DashboardAgentRow } from '@/lib/agent-status/presentation/dashboard-agent-row'
import { useBotForChatTab } from '@/lib/bots/workspaces/bot-workspace'
import { isOwnBotHome } from '../../../../../shared/bots/chats/bot-home-of'

type WorktreeTabs = NonNullable<AppState['tabsByWorktree'][string]>

const tabIndexByTabs = new WeakMap<WorktreeTabs, ReadonlyMap<string, WorktreeTabs[number]>>()

function getIndexedTab(
  tabs: WorktreeTabs | undefined,
  tabId: string
): WorktreeTabs[number] | undefined {
  if (!tabs) {
    return undefined
  }
  let tabIndex = tabIndexByTabs.get(tabs)
  if (!tabIndex) {
    tabIndex = new Map(tabs.map((tab) => [tab.id, tab]))
    tabIndexByTabs.set(tabs, tabIndex)
  }
  return tabIndex.get(tabId)
}

export function useAgentRowConversationName(agent: DashboardAgentRow): string | null {
  return useAgentRowConversationNaming(agent).name
}

/** The row's name, and whether it names a forked native chat (drawn with the fork mark). */
export function useAgentRowConversationNaming(agent: DashboardAgentRow): {
  name: string | null
  forked: boolean
} {
  const parentPaneKey = agent.entry.orchestration?.parentPaneKey
  const usesParentTab =
    agent.lineage?.depth === 1 &&
    parentPaneKey !== undefined &&
    parsePaneKey(parentPaneKey)?.tabId === agent.tab.id
  const cannotOwnTabName = agent.rowSource === 'subagent' || usesParentTab
  const worktreeId = cannotOwnTabName ? null : agent.tab.worktreeId
  const tabId = cannotOwnTabName ? null : agent.tab.id
  const generatedTitlesEnabled = useAppStoreKeyWhen(
    !cannotOwnTabName,
    'settings',
    (s) => s?.tabAutoGenerateTitle === true,
    false
  )
  const liveTab = useAppStoreEntry('tabsByWorktree', worktreeId, (tabs) =>
    getIndexedTab(tabs, agent.tab.id)
  )
  const executionHostId = useAppStoreFields(workspaceOwnerKeys, (s) =>
    getExecutionHostIdForWorktree(s, agent.tab.worktreeId)
  )
  const tab = liveTab ?? agent.tab
  const reported = agent.entry.providerSession
  const rowSessionId = useAppStoreFieldsWhen(
    !cannotOwnTabName,
    livePaneNameSessionKeys,
    (s) => livePaneNameSessionId(s, agent.entry, executionHostId, tab),
    undefined
  )
  const ownSlot = sessionNameSlotForPane(tab, agent.agentType, rowSessionId)
  // A mirrored tab with a host-published slot already has its owner's resolved name.
  const hostNamed = Boolean(ownSlot && tab.sessionTitleFromHost)
  const userTitle = useCanonicalSessionTitle(
    executionHostId,
    agent.agentType,
    hostNamed ? undefined : rowSessionId
  )
  const nameRecord = useSessionNameRecord(
    !hostNamed && rowSessionId && isAiVaultTitleAgent(agent.agentType)
      ? {
          executionHostId,
          agent: agent.agentType,
          sessionId: rowSessionId,
          ...(reported?.transcriptPath ? { transcriptPath: reported.transcriptPath } : {})
        }
      : null,
    Boolean(reported)
  )
  const structuredTab = useAppStoreEntry('unifiedTabsByWorktree', worktreeId, (tabs) => {
    const tab = workspaceTabById(tabs, agent.tab.id)
    return tab?.contentType === 'agent-session' ? tab : undefined
  })
  const chatNaming = useStructuredChatTabNaming(structuredTab)
  const homeBot = useBotForChatTab(
    structuredTab ? agent.tab.worktreeId : null,
    structuredTab?.executionHostId
  )
  // The viewer's own Home is "Home"; every other chat, a teammate's Home too, by the host's name.
  const conversationName =
    structuredTab && isOwnBotHome(homeBot, structuredTab.entityId) ? 'Home' : chatNaming.name
  const ownLeafId = cannotOwnTabName ? null : parsePaneKey(agent.paneKey)?.leafId
  const paneLiveTitle = useLivePaneTitlesValue(tabId, (layout, titles) =>
    resolveAgentRowPaneLiveTitle(layout, titles, ownLeafId, agent.runtimePaneId)
  )
  const baseTab = liveTab ?? agent.tab
  // A split pane never takes the tab's title, which follows whichever pane is focused.
  const liveTerminalTitle = useLiveTerminalTabTitle(
    paneLiveTitle === undefined ? tabId : null,
    baseTab.title
  )
  // Why: synthetic and same-tab child rows do not own the parent tab's name.
  if (cannotOwnTabName) {
    return { name: null, forked: false }
  }
  const structuredName =
    structuredTab &&
    structuredChatDisplayName(
      structuredTab.customLabel,
      conversationName,
      structuredTab.label,
      chatNaming.userNamed ? 'user' : undefined
    )
  if (structuredName) {
    return { name: structuredName, forked: chatNaming.forkSourceId !== null }
  }
  const aiVaultTitle = nameRecord
    ? projectSessionNameSlot({
        agent: nameRecord.agent,
        sessionId: nameRecord.sessionId,
        previous: ownSlot,
        title: nameRecord,
        manualTitle: userTitle ?? null
      })
    : ownSlot
  // Why: attributed rows can arrive before their tab metadata.
  const effectiveTab =
    liveTerminalTitle !== baseTab.title ? { ...baseTab, title: liveTerminalTitle } : baseTab
  const name = getAgentRowConversationName(
    aiVaultTitle === effectiveTab.aiVaultTitle ? effectiveTab : { ...effectiveTab, aiVaultTitle },
    agent.agentType,
    generatedTitlesEnabled,
    paneLiveTitle,
    {
      userTitle,
      identityFallbackTitle:
        rowSessionId && isTuiAgent(agent.agentType)
          ? mintAgentSessionFallbackTitle(agent.agentType, rowSessionId)
          : null
    }
  )
  return { name, forked: false }
}
