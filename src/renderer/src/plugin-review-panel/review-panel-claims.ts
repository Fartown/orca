import { create } from 'zustand'
import {
  REVIEW_PANEL_CLAIM_COMMAND_ID,
  REVIEW_PANEL_CLAIM_TIMEOUT_MS,
  parseReviewPanelClaim
} from '../../../shared/plugin-review-panel/review-panel-claim'
import { pluginPanelTabKey } from '../../../shared/plugins/frames/plugin-tab-key'
import { useAppStore } from '@/store'

export type ReviewPanelClaimer = { pluginKey: string; panelTabKeys: readonly string[] }

type ReviewPanelClaimsState = {
  /** Plugin panel tab claimed per worktree; null when asked and no plugin claimed it. */
  claims: Record<string, string | null>
}

export const useReviewPanelClaims = create<ReviewPanelClaimsState>()(() => ({ claims: {} }))

const latestAsk = new Map<string, number>()
let askCounter = 0

async function askClaimer(claimer: ReviewPanelClaimer): Promise<string | null> {
  try {
    const answer = await window.api.plugins.invokeCommand({
      pluginKey: claimer.pluginKey,
      commandId: REVIEW_PANEL_CLAIM_COMMAND_ID,
      timeoutMs: REVIEW_PANEL_CLAIM_TIMEOUT_MS
    })
    const claim = parseReviewPanelClaim(answer)
    const tabKey = claim ? pluginPanelTabKey(claimer.pluginKey, claim.panelId) : null
    return tabKey && claimer.panelTabKeys.includes(tabKey) ? tabKey : null
  } catch {
    return null
  }
}

/**
 * Asks each claiming plugin about the focused worktree; the first to name one of its own live
 * panels wins. The plugin reads the focused workspace itself, so an answer that lands after the
 * focus moved is dropped.
 */
export async function refreshReviewPanelClaim(
  worktreeId: string,
  claimers: readonly ReviewPanelClaimer[]
): Promise<void> {
  const ask = ++askCounter
  latestAsk.set(worktreeId, ask)
  let claimed: string | null = null
  for (const claimer of claimers) {
    claimed = await askClaimer(claimer)
    if (claimed) {
      break
    }
  }
  if (latestAsk.get(worktreeId) !== ask || useAppStore.getState().activeWorktreeId !== worktreeId) {
    return
  }
  if (useReviewPanelClaims.getState().claims[worktreeId] !== claimed) {
    useReviewPanelClaims.setState((state) => ({
      claims: { ...state.claims, [worktreeId]: claimed }
    }))
  }
}
