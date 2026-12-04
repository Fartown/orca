import {
  chatPaneKey,
  structuredAgentSessionPaneLeaf
} from '../../shared/agent-session/view/chat-pane-address'
import { parsePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import type { LocalTaskStatusRow } from '../../shared/local-tasks/local-task-attention-rules'
import type { LocalTaskSessionLink } from '../../shared/local-tasks/local-task-link-types'

/** The host's own pane for a session recorded before its pane reported. */
export function findLocalTaskPane(
  link: LocalTaskSessionLink,
  knownPaneKeys: () => readonly string[],
  claimedPanes: ReadonlySet<string>
): string | null {
  if (link.surface === 'chat') {
    if (!link.sessionId) {
      return link.paneKey
    }
    const canonical = chatPaneKey(link.sessionId)
    // A saved tab-addressed chat follows its conversation only when its original tab and leaf match.
    const legacy = link.tabId && `${link.tabId}:${structuredAgentSessionPaneLeaf(link.sessionId)}`
    return !link.paneKey || link.paneKey === legacy ? canonical : link.paneKey
  }
  if (link.paneKey) {
    return link.paneKey
  }
  if (!link.tabId) {
    return null
  }
  // Why only a lone candidate: in a split tab any reporting pane may be another agent's.
  const candidates = knownPaneKeys().filter(
    (paneKey) => parsePaneKey(paneKey)?.tabId === link.tabId && !claimedPanes.has(paneKey)
  )
  return candidates.length === 1 ? candidates[0] : null
}

/** A structured session can hold several subjects on one pane; the newest report speaks. */
export function latestLocalTaskRow(rows: readonly LocalTaskStatusRow[]): LocalTaskStatusRow | null {
  let latest: LocalTaskStatusRow | null = null
  for (const row of rows) {
    if (!latest || row.receivedAt > latest.receivedAt) {
      latest = row
    }
  }
  return latest
}
