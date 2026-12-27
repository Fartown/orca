import type { HookListenerState } from '../agent-hook-listener/listener-state'
import type { AgentHookEventPayload } from '../agent-hook-listener/listener-event'
import type { ParsedHookEnvelope } from '../agent-hook-listener/hook-envelope'
import { extractPromptText } from '../agent-hook-listener/prompt-fields'
import { routeJcodeHelperHook } from '../agent-hook-listener/providers/jcode/jcode-helper-permission-wait'
import type { AgentHookSource } from '../agent-hook-listener/transport/agent-hook-relay'
import type { AgentProviderSessionMetadata } from '../agent-session/lifecycle/agent-session-resume'
import { readAgentProcessIdentity } from '../agent-status/process/agent-process-presence'
import { shouldRejectClaudeSessionReplacement } from '../claude-session-ownership/claude-session-activity'
import {
  shouldRejectCodexTitleTask,
  shouldRejectUnbackedCodexSessionEvent
} from './codex-title-task-admission'
import { isCodexFamilyAgent } from '../trae-agent/codex-family'

export type SessionHookOptions = {
  /** Provider folds may be isolated; process ownership belongs to the execution host. */
  claudeSessionOwnerState?: HookListenerState
  bindingStatusByPaneKey?: ReadonlyMap<string, AgentHookEventPayload>
}

/**
 * Session admission runs before any provider fold: a refused hook normalizes to null, every other
 * hook continues to upstream's jcode helper route, so the guard costs no lines in the normalizer.
 */
export function routeAdmittedHook(
  state: HookListenerState,
  source: AgentHookSource,
  envelope: ParsedHookEnvelope,
  session: AgentProviderSessionMetadata | null,
  options: SessionHookOptions
): AgentHookEventPayload | null | undefined {
  const { paneKey, record, eventName, hookPayloadRecord } = envelope
  // Only the owner's own `/clear` starts a session this way; a background call's start says `startup`.
  const isClearStart = eventName === 'SessionStart' && hookPayloadRecord.source === 'clear'
  if (
    !admitSessionHook(state, source, paneKey, session, record, options, isClearStart) ||
    rejectTitleHook(state, source, paneKey, session, extractPromptText(hookPayloadRecord).text)
  ) {
    return null
  }
  return routeJcodeHelperHook(state, source, envelope, options.bindingStatusByPaneKey)
}

export function admitSessionHook(
  state: HookListenerState,
  source: AgentHookSource,
  paneKey: string,
  session: AgentProviderSessionMetadata | null,
  envelope: Record<string, unknown>,
  options: { claudeSessionOwnerState?: HookListenerState },
  isClearStart: boolean
): boolean {
  if (
    isCodexFamilyAgent(source) &&
    shouldRejectUnbackedCodexSessionEvent(state, paneKey, session, source)
  ) {
    return false
  }
  if (source === 'claude') {
    if (
      !isClearStart &&
      shouldRejectClaudeSessionReplacement(
        options.claudeSessionOwnerState ?? state,
        paneKey,
        session?.id,
        readAgentProcessIdentity(envelope.agentProcess)
      )
    ) {
      return false
    }
    // A refused replacement must not consume the incumbent's restored-state marker.
    state.claudeUnconfirmedRestoredStatusPaneKeys.delete(paneKey)
  }
  return true
}

export function rejectTitleHook(
  state: HookListenerState,
  source: AgentHookSource,
  paneKey: string,
  session: AgentProviderSessionMetadata | null,
  prompt: string | undefined
): boolean {
  return (
    isCodexFamilyAgent(source) && shouldRejectCodexTitleTask(state, paneKey, session?.id, prompt)
  )
}
