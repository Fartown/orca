import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isTuiAgent } from '../../../shared/agent-launch/catalog/tui-agent-config'
import type { AgentType } from '../../../shared/agent-status/contracts/agent-status-types'
import type { TerminalTab } from '../../../shared/workspace-layout/terminal-tab-types'
import { resolveTerminalTabTitle } from '../../../shared/workspace-layout/tab-groups/tab-title-resolution'
import { stripLeadingAgentTitleDecoration } from '../../../shared/agent-status/title/agent-title-decoration'

/** Display fields only; the caller resolves the pane's agent identity separately. */
export type SessionTabTitleModel = Pick<
  TerminalTab,
  | 'id'
  | 'worktreeId'
  | 'title'
  | 'customTitle'
  | 'color'
  | 'shellOverride'
  | 'launchAgent'
  | 'aiVaultTitle'
>

export function useSessionTabTitles(
  tab: Pick<TerminalTab, 'title' | 'customTitle' | 'launchAgent' | 'aiVaultTitle'>,
  agent: AgentType | null | undefined,
  titleIsUserNamed = false
): { tabTitle: string; displayTitle: string } {
  const userTitle = titleIsUserNamed ? tab.title : tab.customTitle
  const generatedTitlesEnabled = useAppStoreKey(
    'settings',
    (settings) => settings?.tabAutoGenerateTitle === true
  )
  const tabTitle = resolveTerminalTabTitle(
    {
      ...tab,
      customTitle: userTitle,
      launchAgent: tab.launchAgent ?? (isTuiAgent(agent) ? agent : undefined)
    },
    generatedTitlesEnabled,
    tab.title
  )
  const nativeTitle =
    tab.aiVaultTitle?.providerName?.kind === 'named' ? tab.aiVaultTitle.providerName.title : null
  // A glyph in a name someone gave is text, not agent status.
  const isGivenName = nativeTitle === tabTitle || userTitle?.trim() === tabTitle
  return {
    tabTitle,
    displayTitle: isGivenName || !agent ? tabTitle : stripLeadingAgentTitleDecoration(tabTitle)
  }
}
