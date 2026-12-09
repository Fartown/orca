import { useEffect, useMemo } from 'react'
import { REVIEW_PANEL_CLAIM_COMMAND_ID } from '../../../shared/plugin-review-panel/review-panel-claim'
import { pluginWorkspaceRemoteForWorktree } from '../../../shared/plugin-workspace-remote/plugin-workspace-remote'
import { useAppStore } from '@/store'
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
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const pluginSystemEnabled = useAppStore((s) => s.settings?.pluginSystemEnabled === true)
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

  // Why two strings: a selector must return a stable value, and the projection builds an object.
  const remoteName = useAppStore((s) =>
    worktreeId ? pluginWorkspaceRemoteForWorktree(s.repos, worktreeId)?.name : undefined
  )
  const remoteUrl = useAppStore((s) =>
    worktreeId ? pluginWorkspaceRemoteForWorktree(s.repos, worktreeId)?.url : undefined
  )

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
