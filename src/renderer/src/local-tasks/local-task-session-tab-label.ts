import { resolvePinnedTabLabel } from '@/store/slices/tabs/closing/pinned-tab-close-guard'
import type { AppState } from '@/store/types'
import { firstSessionNamePrompt } from '@/session-names/session-name-prompt-projection'
import {
  getAgentRowConversationName,
  resolveAgentConversationLiveTitle
} from '../../../shared/agent-status/presentation/agent-row-conversation-name'
import { deriveGeneratedTabTitle } from '../../../shared/agent-status/presentation/agent-tab-title'
import { parsePaneKey } from '../../../shared/workspace-layout/stable-pane-id'
import type { LocalTaskSessionLink } from '../../../shared/local-tasks/local-task-link-types'

/** What names a session in this window; a session link carries all of it. */
export type LocalTaskSessionTabRef = Pick<
  LocalTaskSessionLink,
  'worktreeId' | 'paneKey' | 'tabId' | 'sessionId'
>

function tabLabel(state: AppState, link: LocalTaskSessionTabRef): string | null {
  if (!link.worktreeId) {
    return null
  }
  const paneTabId = link.paneKey ? (parsePaneKey(link.paneKey)?.tabId ?? null) : null
  for (const id of [paneTabId, link.tabId, link.sessionId]) {
    const label = id ? resolvePinnedTabLabel(state, link.worktreeId, id).trim() : ''
    if (label) {
      return label
    }
  }
  return null
}

/**
 * What the agent itself reports for the pane, when this window has no tab for it: the terminal
 * title it set, else the name upstream derives from its first prompt, under the same setting that
 * lets upstream name tabs that way. Read from the status this window already holds; a pane on a
 * host out of contact has none, and nothing is asked for it.
 */
function agentStatusLabel(state: AppState, link: LocalTaskSessionTabRef): string | null {
  const entry = link.paneKey ? state.agentStatusByPaneKey.get(link.paneKey) : undefined
  if (!entry) {
    return null
  }
  const title = entry.terminalTitle
    ? resolveAgentConversationLiveTitle(entry.terminalTitle, entry.agentType, undefined)
    : null
  if (title || state.settings?.tabAutoGenerateTitle !== true) {
    return title
  }
  return deriveGeneratedTabTitle(firstSessionNamePrompt(entry) ?? '')
}

/**
 * The session's name as this window knows it, which tells two sessions in one state apart: the tab
 * strip's label, else the agent's own terminal title or prompt-derived name; null leaves the caller
 * to the agent's name. Ids are this client's (`local-task-client-rows.ts`).
 */
export function selectLocalTaskSessionTabLabel(
  state: AppState,
  link: LocalTaskSessionTabRef
): string | null {
  return tabLabel(state, link) ?? agentStatusLabel(state, link)
}

/**
 * A name someone or the agent gave the session, for a task draft's title; null while a terminal
 * tab still shows its placeholder ("Claude 1a2b3c4d"), so the draft keeps the first prompt.
 */
export function selectLocalTaskSessionGivenName(
  state: AppState,
  link: LocalTaskSessionTabRef
): string | null {
  const tabId = link.paneKey ? (parsePaneKey(link.paneKey)?.tabId ?? null) : null
  const worktreeId = link.worktreeId
  if (!worktreeId || !tabId) {
    return selectLocalTaskSessionTabLabel(state, link)
  }
  // Why: a hosted terminal's status reports the bare placeholder upstream filters only when numbered.
  const reported = (): string | null => {
    const name = agentStatusLabel(state, link)
    return name && !/^terminal$/i.test(name.trim()) ? name : null
  }
  const entityId =
    (state.unifiedTabsByWorktree?.[worktreeId] ?? []).find((tab) => tab.id === tabId)?.entityId ??
    tabId
  const terminal = (state.tabsByWorktree?.[worktreeId] ?? []).find((tab) => tab.id === entityId)
  if (!terminal) {
    return reported()
  }
  const agent = link.paneKey ? state.agentStatusByPaneKey.get(link.paneKey)?.agentType : undefined
  return (
    getAgentRowConversationName(terminal, agent, state.settings?.tabAutoGenerateTitle === true) ??
    reported()
  )
}
