import type { AgentHookSource } from '../agent-hook-listener/transport/agent-hook-relay'
import type { AgentProviderSessionMetadata } from '../agent-session/lifecycle/agent-session-resume'
import type { AgentStatusPayload } from '../agent-status/contracts/agent-status-types'
import type { HookListenerState } from '../agent-hook-listener/listener-state'
import { shouldRejectClaudeSessionReplacement } from '../claude-session-ownership/claude-session-activity'
import { isCodexThreadTitleGenerationPrompt } from '../codex-thread-title-generation'
import { isCodexFamilyAgent, sameCodexFamilyAgent } from '../trae-agent/codex-family'
import {
  shouldRejectCodexTitleTask,
  shouldRejectUnbackedCodexSessionEvent
} from './codex-title-task-admission'

export type RelaySessionAdmission = {
  state: HookListenerState
  paneKey: string
  source: AgentHookSource | undefined
  providerSession: AgentProviderSessionMetadata | undefined
  explicitPrompt: boolean
  /** A relay that publishes process presence already ran this guard against the true sender. */
  relayAppliedClaudeGuard?: boolean
}

/** Relay events reach the same session-ownership rules the local ingest path applies. */
export function shouldRejectRelaySessionEvent(event: RelaySessionAdmission): boolean {
  const { state, paneKey, source, providerSession } = event
  if (isCodexFamilyAgent(source)) {
    return shouldRejectUnbackedCodexSessionEvent(state, paneKey, providerSession, source)
  }
  if (source === 'claude') {
    return (
      event.relayAppliedClaudeGuard !== true &&
      shouldRejectClaudeSessionReplacement(state, paneKey, providerSession?.id)
    )
  }
  return false
}

export function shouldRejectRelayCodexTitleTask(
  event: RelaySessionAdmission,
  payload: AgentStatusPayload
): boolean {
  return (
    isCodexFamilyAgent(event.source) &&
    shouldRejectCodexTitleTask(
      event.state,
      event.paneKey,
      event.providerSession?.id,
      event.explicitPrompt ? payload.prompt : undefined
    )
  )
}

/** Old relays can echo the utility prompt on the real parent's later Stop. */
export function restoreRelayEchoedPrompt<Payload extends AgentStatusPayload>(
  event: RelaySessionAdmission,
  payload: Payload
): Payload {
  const previous = event.state.lastStatusByPaneKey.get(event.paneKey)
  if (
    !previous ||
    !sameCodexFamilyAgent(previous.source, event.source) ||
    event.explicitPrompt ||
    !event.providerSession?.id ||
    previous.providerSession?.id !== event.providerSession.id ||
    !isCodexThreadTitleGenerationPrompt(payload.prompt)
  ) {
    return payload
  }
  return { ...payload, prompt: previous.payload.prompt }
}
