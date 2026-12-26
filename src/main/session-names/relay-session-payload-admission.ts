import type { HookListenerState } from '../../shared/agent-hook-listener/listener-state'
import type { AgentHookSource } from '../../shared/agent-hook-listener/transport/agent-hook-relay'
import type { AgentProviderSessionMetadata } from '../../shared/agent-session/lifecycle/agent-session-resume'
import type { ParsedAgentStatusPayload } from '../../shared/agent-status/contracts/agent-status-types'
import type { AgentProcessPresence } from '../../shared/agent-status/process/agent-process-presence'
import {
  restoreRelayEchoedPrompt,
  shouldRejectRelayCodexTitleTask,
  shouldRejectRelaySessionEvent
} from '../../shared/session-names/relay-session-admission'

/** What a relay envelope says about the hook behind its payload, already validated. */
type RelayedHook = {
  source?: AgentHookSource
  providerSession?: AgentProviderSessionMetadata
  hookEventName?: string
  agentPresence?: AgentProcessPresence
  hasExplicitPrompt?: boolean
}

/**
 * The payload a relay envelope states, or null when it belongs to another session on the pane
 * or is a Codex title task. Every step only drops or rewrites the prompt, so running it ahead of
 * the remaining relay-ingest fences admits exactly what running it between them did.
 */
export function admitRelayPayload(
  state: HookListenerState,
  paneKey: string,
  stated: ParsedAgentStatusPayload | null,
  hook: RelayedHook
): ParsedAgentStatusPayload | null {
  if (!stated) {
    return null
  }
  const admission = {
    state,
    paneKey,
    source: hook.source,
    providerSession: hook.providerSession,
    explicitPrompt: hook.hasExplicitPrompt === true || hook.hookEventName === 'UserPromptSubmit',
    relayAppliedClaudeGuard: hook.agentPresence !== undefined
  }
  if (
    shouldRejectRelaySessionEvent(admission) ||
    shouldRejectRelayCodexTitleTask(admission, stated)
  ) {
    return null
  }
  return restoreRelayEchoedPrompt(admission, stated)
}
