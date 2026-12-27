import {
  pickHostTurnEnd,
  type AgentStatusEntry
} from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { sameAgentStatusSessionOwner } from '../../../../../../shared/agent-status/identity/agent-status-terminal-owner'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { normalizeExecutionHostConnectionId } from '../../../../../../shared/session-names/runtime-host-connection-owner'
import type {
  AgentStatusMetadata,
  AgentStatusRouting,
  AgentStatusPayload,
  AgentStatusTiming
} from '../contracts/agent-status-contract'
import {
  isCodexFamilyAgent,
  sameCodexFamilyAgent
} from '../../../../../../shared/trae-agent/codex-family'

function previousLiveTurnContext(
  existing: AgentStatusEntry | undefined,
  agentType: AgentStatusEntry['agentType'],
  routing: AgentStatusRouting | undefined,
  metadata: AgentStatusMetadata | undefined,
  executionHostId?: ExecutionHostId
): AgentStatusEntry | undefined {
  if (!existing || !isCodexFamilyAgent(agentType)) {
    return existing
  }
  return !sameCodexFamilyAgent(existing.agentType, agentType) ||
    !sameAgentStatusSessionOwner(
      {
        connectionId: normalizeExecutionHostConnectionId(executionHostId, existing.connectionId),
        worktreeId: existing.worktreeId,
        providerSession: existing.providerSession
      },
      {
        connectionId: normalizeExecutionHostConnectionId(
          executionHostId,
          routing?.connectionId === undefined ? existing.connectionId : routing.connectionId
        ),
        worktreeId: routing?.worktreeId ?? existing.worktreeId,
        providerSession: metadata?.providerSession
      }
    )
    ? undefined
    : existing
}

export function resolveAgentStatusLiveEntryTiming(
  existing: AgentStatusEntry | undefined,
  agentType: AgentStatusEntry['agentType'],
  {
    payload,
    timing,
    routing,
    metadata,
    updatedAt,
    executionHostId
  }: {
    payload: AgentStatusPayload
    timing?: AgentStatusTiming
    routing?: AgentStatusRouting
    metadata?: AgentStatusMetadata
    updatedAt: number
    executionHostId?: ExecutionHostId
  },
  commandCodeNewTurn: boolean
) {
  const previousTurn = previousLiveTurnContext(
    existing,
    agentType,
    routing,
    metadata,
    executionHostId
  )
  const stateStartedAt =
    timing?.stateStartedAt ??
    (commandCodeNewTurn
      ? updatedAt
      : previousTurn && previousTurn.state === payload.state
        ? previousTurn.stateStartedAt
        : updatedAt)
  const turnStartedAt =
    timing?.turnStartedAt ??
    (previousTurn && previousTurn.state === payload.state ? previousTurn.turnStartedAt : undefined)
  const turnEnd =
    timing?.turnEndedAt !== undefined || timing?.turnEndDisposition !== undefined
      ? pickHostTurnEnd(timing)
      : previousTurn && previousTurn.state === payload.state
        ? pickHostTurnEnd(previousTurn)
        : {}
  return { stateStartedAt, turnStartedAt, turnEnd }
}
