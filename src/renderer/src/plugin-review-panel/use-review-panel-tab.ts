import { useEffect, useMemo } from 'react'
import { REVIEW_PANEL_CLAIM_COMMAND_ID } from '../../../shared/plugin-review-panel/review-panel-claim'
import { projectPluginWorkspaceRemote } from '../../../shared/plugin-workspace-remote/plugin-workspace-remote'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  isLivePlugin,
  usePluginPanelsStore
} from '@/store/plugins/catalog/plugin-contribution-catalog'
import {
  refreshReviewPanelClaim,
  useReviewPanelClaims,
  type ReviewPanelClaimer
} from './review-panel-claims'

const CHECKS_TAB = 'checks'

/**
 * The right-sidebar tab to render for `tab`: a plugin's panel in place of Checks when that plugin
 * claimed the active worktree's review, `tab` itself otherwise.
 */
export function useReviewPanelTab(tab: string): string {
  const worktreeId = useAppStoreKey('activeWorktreeId')
  const pluginSystemEnabled = useAppStoreKey(
    'settings',
    (settings) => settings?.pluginSystemEnabled === true
  )
  // Why the store, not usePluginPanels: this must not start a plugin-list load on its own.
  const plugins = usePluginPanelsStore((s) => s.plugins)
  const claimers = useMemo<ReviewPanelClaimer[]>(
    () =>
      pluginSystemEnabled
        ? plugins
            .filter(
              (plugin) =>
                isLivePlugin(plugin) &&
                plugin.commands.some((command) => command.id === REVIEW_PANEL_CLAIM_COMMAND_ID)
            )
            .map((plugin) => ({
              pluginKey: plugin.pluginKey,
              panelTabKeys: plugin.panels.map((panel) => panel.tabKey)
            }))
        : [],
    [plugins, pluginSystemEnabled]
  )
  const claimed = useReviewPanelClaims((s) => (worktreeId ? s.claims[worktreeId] : null) ?? null)
  const showingChecks = tab === CHECKS_TAB

  // Why the recorded identity: selectors run on every store update, so the credential-stripping
  // projection waits for the memo and reruns only when the record itself changes.
  const repoId = worktreeId ? getRepoIdFromWorktreeId(worktreeId) : null
  const identity = useAppStoreKey('repos', (repos) =>
    repoId ? repos.find((repo) => repo.id === repoId)?.gitRemoteIdentity : undefined
  )
  const remote = useMemo(() => projectPluginWorkspaceRemote(identity), [identity])
  const remoteName = remote?.name
  const remoteUrl = remote?.url

  // Asked on every focus change, remote change and return to Checks; never on a timer.
  useEffect(() => {
    if (worktreeId && claimers.length > 0) {
      const question =
        remoteName && remoteUrl ? { remote: { name: remoteName, url: remoteUrl } } : null
      void refreshReviewPanelClaim(worktreeId, question, claimers)
    }
  }, [worktreeId, remoteName, remoteUrl, claimers, showingChecks])

  const claimStillLive =
    claimed !== null && claimers.some((claimer) => claimer.panelTabKeys.includes(claimed))
  return showingChecks && claimStillLive ? claimed : tab
}
