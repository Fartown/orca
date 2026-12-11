import type { ParsedAgentStatusPayload } from '../agent-status/contracts/agent-status-types'
import type { HookListenerState } from '../agent-hook-listener/listener-state'
import { normalizeCodexEvent } from '../agent-hook-listener/providers/codex/codex-events'

/** TRAE CLI posts Codex-shaped hook payloads; only the reported agent differs. */
export function normalizeTraeEvent(
  state: HookListenerState,
  eventName: unknown,
  promptText: string,
  paneKey: string,
  hookPayload: Record<string, unknown>
): ParsedAgentStatusPayload | null {
  const normalized = normalizeCodexEvent(state, eventName, promptText, paneKey, hookPayload)
  return normalized ? { ...normalized, agentType: 'trae' } : null
}
