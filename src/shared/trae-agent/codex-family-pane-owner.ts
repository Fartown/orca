import type { HookListenerState } from '../agent-hook-listener/listener-state'
import { discardCodexPaneOwner } from '../agent-hook-listener/providers/codex/codex-pane-transcript-retirement'
import { isCodexFamilyAgent } from './codex-family'

/** A Codex or TRAE row's teardown drops the Codex provider state both of them feed. */
export function discardCodexFamilyPaneOwner(
  state: HookListenerState,
  paneKey: string,
  agent: string | null | undefined
): void {
  if (isCodexFamilyAgent(agent)) {
    discardCodexPaneOwner(state, paneKey)
  }
}
