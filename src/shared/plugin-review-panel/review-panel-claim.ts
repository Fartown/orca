import { isPluginManifestId } from '../plugins/installation/plugin-id-format'

/**
 * A plugin that registers this command is handed a workspace's remote and answers which of its
 * own panels shows that workspace's review, or null when the workspace is not its to show.
 */
export const REVIEW_PANEL_CLAIM_COMMAND_ID = 'review.panelForWorkspace'
/** Past this the built-in Checks panel stays; a slow worker never blocks the sidebar. */
export const REVIEW_PANEL_CLAIM_TIMEOUT_MS = 2_000

export type ReviewPanelClaim = { panelId: string }
/** What the command receives as its arguments: the remote Orca recorded for the workspace. */
export type ReviewPanelClaimQuestion = { remote: { name: string; url: string } }

/** Why a string too: the worker bridge may hand back a handler's JSON as text. */
export function parseReviewPanelClaim(answer: unknown): ReviewPanelClaim | null {
  let value = answer
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (typeof value !== 'object' || value === null || !('panelId' in value)) {
    return null
  }
  const { panelId } = value
  return typeof panelId === 'string' && isPluginManifestId(panelId) ? { panelId } : null
}
