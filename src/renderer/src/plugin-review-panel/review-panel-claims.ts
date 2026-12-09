import { create } from 'zustand'
import {
  REVIEW_PANEL_CLAIM_COMMAND_ID,
  REVIEW_PANEL_CLAIM_TIMEOUT_MS,
  parseReviewPanelClaim,
  type ReviewPanelClaimQuestion
} from '../../../shared/plugin-review-panel/review-panel-claim'
import { pluginPanelTabKey } from '../../../shared/plugins/frames/plugin-tab-key'

export type ReviewPanelClaimer = { pluginKey: string; panelTabKeys: readonly string[] }

type ReviewPanelClaimsState = {
  /** Plugin panel tab claimed per worktree; null when asked and no plugin claimed it. */
  claims: Record<string, string | null>
}

export const useReviewPanelClaims = create<ReviewPanelClaimsState>()(() => ({ claims: {} }))

const latestAsk = new Map<string, number>()
let askCounter = 0

/** Why our own clock: main's `timeoutMs` only bounds when the worker starts, not its handler. */
function withinClaimTimeout<T>(answer: Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), REVIEW_PANEL_CLAIM_TIMEOUT_MS)
    answer.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(null)
      }
    )
  })
}

async function askClaimer(
  claimer: ReviewPanelClaimer,
  question: ReviewPanelClaimQuestion
): Promise<string | null> {
  const answer = await withinClaimTimeout(
    window.api.plugins.invokeCommand({
      pluginKey: claimer.pluginKey,
      commandId: REVIEW_PANEL_CLAIM_COMMAND_ID,
      args: question,
      timeoutMs: REVIEW_PANEL_CLAIM_TIMEOUT_MS
    })
  )
  const claim = parseReviewPanelClaim(answer)
  const tabKey = claim ? pluginPanelTabKey(claimer.pluginKey, claim.panelId) : null
  return tabKey && claimer.panelTabKeys.includes(tabKey) ? tabKey : null
}

/**
 * Asks each claiming plugin about one worktree's remote; the first to name one of its own live
 * panels wins. The remote travels in the question, so the answer never depends on which
 * workspace the plugin host believes is focused. A newer ask for the worktree supersedes this one.
 */
export async function refreshReviewPanelClaim(
  worktreeId: string,
  question: ReviewPanelClaimQuestion | null,
  claimers: readonly ReviewPanelClaimer[]
): Promise<void> {
  const ask = ++askCounter
  latestAsk.set(worktreeId, ask)
  let claimed: string | null = null
  if (question) {
    for (const claimer of claimers) {
      claimed = await askClaimer(claimer, question)
      if (claimed) {
        break
      }
    }
  }
  if (latestAsk.get(worktreeId) !== ask) {
    return
  }
  if (useReviewPanelClaims.getState().claims[worktreeId] !== claimed) {
    useReviewPanelClaims.setState((state) => ({
      claims: { ...state.claims, [worktreeId]: claimed }
    }))
  }
}
