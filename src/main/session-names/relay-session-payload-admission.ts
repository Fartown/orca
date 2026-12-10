import { normalizeAgentStatusPayload } from '../../shared/agent-status/contracts/agent-status-types'
import type { HookListenerState } from '../../shared/agent-hook-listener/listener-state'
import { readAgentProcessPresence } from '../../shared/agent-status/process/agent-process-presence'
import {
  restoreRelayEchoedPrompt,
  shouldRejectRelayCodexTitleTask,
  shouldRejectRelaySessionEvent
} from '../../shared/session-names/relay-session-admission'
import {
  normalizeRemoteEnvelopeFields,
  resolveStatedPayload,
  type RemoteAgentStatusEnvelope,
  type RemoteEnvelopeFields
} from '../agent-hooks/server/server-remote-envelope-normalization'

/** The turn a relay envelope states against this host's shown row, then admitted for its session. */
export function admitRelayPayload(
  state: HookListenerState,
  paneKey: string,
  envelope: RemoteAgentStatusEnvelope,
  connectionId: string | null
): ReturnType<typeof normalizeAgentStatusPayload> {
  const fields = normalizeRemoteEnvelopeFields(envelope)
  const shownRow = state.lastStatusByPaneKey.get(paneKey)
  const statedPayload = resolveStatedPayload(envelope, fields, shownRow, connectionId)
  return (
    statedPayload &&
    admitRelaySessionPayload(state, paneKey, { ...envelope, payload: statedPayload }, fields)
  )
}

/**
 * The relay payload normalized for main, or null when it belongs to another session on the pane
 * or is a Codex title task. Every step only drops or rewrites the prompt, so running it ahead of
 * the remaining remote-ingest fences admits exactly what running it between them did.
 */
function admitRelaySessionPayload(
  state: HookListenerState,
  paneKey: string,
  envelope: RemoteAgentStatusEnvelope,
  { source, providerSession, hookEventName }: RemoteEnvelopeFields
): ReturnType<typeof normalizeAgentStatusPayload> {
  const payload = normalizeAgentStatusPayload(envelope.payload)
  if (!payload) {
    return null
  }
  const admission = {
    state,
    paneKey,
    source,
    providerSession,
    explicitPrompt: envelope.hasExplicitPrompt === true || hookEventName === 'UserPromptSubmit',
    relayAppliedClaudeGuard: readAgentProcessPresence(envelope.agentPresence) !== undefined
  }
  if (
    shouldRejectRelaySessionEvent(admission) ||
    shouldRejectRelayCodexTitleTask(admission, payload)
  ) {
    return null
  }
  return restoreRelayEchoedPrompt(admission, payload)
}
