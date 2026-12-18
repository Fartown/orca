import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { AgentType } from '../../shared/agent-status/contracts/agent-status-types'
import type { HookLiveAgentRow } from '../runtime/workspaces/process-listing/hook-live-agent-row'
import type { RuntimeAgentRowSnapshot } from '../runtime/workspaces/process-listing/runtime-hook-agent-row-selection'
import { terminalTitleBlocksExplicitAgentStatus } from '../runtime/workspaces/process-listing/runtime-worktree-status-projection'

type FallbackDoneSegment = HookLiveAgentRow | RuntimeAgentRowSnapshot | AgentStatusIpcPayload | null

type FallbackDoneAgentStatusInput = {
  ownerAgent: string | null
  hookAgentType: string | null
  providerSessionAgentType: string | null
  shownSegment: FallbackDoneSegment
  hasRestatedDone: boolean
  shellTitleBlocksAgent: boolean
}

export type FallbackDoneAgentStatusFields = {
  prompt: string
  agentType?: AgentType
  model?: string
  lastAssistantMessage?: string
  lastAssistantMessageIsToolOutput?: boolean
}

/**
 * Preserve provider agent identity and confirmed done display metadata on main's fallback path
 * when a live idle agent's hook row aged past the 30-minute live freshness window.
 * Positional so the status builder's seam stays one line; `restatedDone` is only set for a done state.
 */
export function resolveFallbackDoneAgentStatusFields(
  ownerAgent: string | null,
  hookRow: { agentType: string | null; providerSessionAgentType: string | null },
  shownSegment: FallbackDoneSegment,
  restatedDone: object | null,
  ptyTitle: string | null
): FallbackDoneAgentStatusFields {
  const input: FallbackDoneAgentStatusInput = {
    ownerAgent,
    hookAgentType: hookRow.agentType,
    providerSessionAgentType: hookRow.providerSessionAgentType,
    shownSegment,
    hasRestatedDone: restatedDone !== null,
    shellTitleBlocksAgent: terminalTitleBlocksExplicitAgentStatus(ptyTitle)
  }
  const sessionOnly =
    input.shownSegment !== null &&
    'providerSessionOnly' in input.shownSegment &&
    input.shownSegment.providerSessionOnly === true
  // Why: a shell title or a session-only row means the agent ended; naming it would claim it still runs.
  const agentEnded = input.shellTitleBlocksAgent || sessionOnly
  const agentType =
    input.ownerAgent ??
    (agentEnded ? undefined : (input.hookAgentType ?? input.providerSessionAgentType ?? undefined))
  if (!input.hasRestatedDone || input.shellTitleBlocksAgent || !input.shownSegment) {
    return {
      prompt: '',
      ...(agentType ? { agentType } : {})
    }
  }
  const isUnconfirmedOrIdentityOnly =
    sessionOnly ||
    ('restoredUnconfirmed' in input.shownSegment && input.shownSegment.restoredUnconfirmed === true)
  if (isUnconfirmedOrIdentityOnly) {
    return {
      prompt: '',
      ...(agentType ? { agentType } : {})
    }
  }
  const payload = 'payload' in input.shownSegment ? input.shownSegment.payload : input.shownSegment
  if (
    payload.state !== 'done' ||
    (input.ownerAgent && payload.agentType && payload.agentType !== input.ownerAgent)
  ) {
    return {
      prompt: '',
      ...(agentType ? { agentType } : {})
    }
  }
  return {
    prompt: payload.prompt ?? '',
    ...(agentType ? { agentType } : {}),
    ...(payload.model ? { model: payload.model } : {}),
    ...(payload.lastAssistantMessage !== undefined
      ? { lastAssistantMessage: payload.lastAssistantMessage }
      : {}),
    ...(payload.lastAssistantMessageIsToolOutput !== undefined
      ? { lastAssistantMessageIsToolOutput: payload.lastAssistantMessageIsToolOutput }
      : {})
  }
}
