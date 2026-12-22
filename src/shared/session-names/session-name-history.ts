import type { AgentStateHistoryEntry } from '../agent-status/lifecycle/agent-state-history'
import type { AgentStatusEntry } from '../agent-status/contracts/agent-status-types'
import { structuralValuesEqualIgnoringUndefined } from '../collections/structural-value-equality'

/** A host-owned structured session keeps its turn, so only other sessions count as replaced. */
export function sessionNameIdentityReplaced(
  previous: Pick<AgentStatusEntry, 'agentType' | 'providerSession'> | undefined,
  payload: Pick<AgentStatusEntry, 'agentType'>,
  metadata:
    | { structuredHostOwned?: boolean; providerSession?: AgentStatusEntry['providerSession'] }
    | undefined
): boolean {
  return (
    metadata?.structuredHostOwned !== true &&
    isSessionNameIdentityReplacement(previous, payload.agentType, metadata?.providerSession)
  )
}

export function isSessionNameIdentityReplacement(
  previous: Pick<AgentStatusEntry, 'agentType' | 'providerSession'> | undefined,
  agent: AgentStatusEntry['agentType'],
  session: AgentStatusEntry['providerSession']
): boolean {
  return Boolean(
    previous?.providerSession &&
    session &&
    (previous.providerSession.id !== session.id ||
      (agent && agent !== 'unknown' && agent !== previous.agentType))
  )
}

type HookRowSessionName = {
  payload: Pick<AgentStatusEntry, 'agentType'>
  providerSession?: AgentStatusEntry['providerSession']
}

/** Hook rows keep the agent in their payload and the session beside it; a replacement restarts the state clock. */
export function hookRowSessionNameReplaced(
  previous: HookRowSessionName | undefined,
  incoming: HookRowSessionName
): boolean {
  return isSessionNameIdentityReplacement(
    previous && {
      agentType: previous.payload.agentType,
      providerSession: previous.providerSession
    },
    incoming.payload.agentType,
    incoming.providerSession
  )
}

/** The state clock a hook row keeps, unless its provider session was replaced. */
export function hookRowStateStartedAt(
  previous: HookRowSessionName | undefined,
  incoming: HookRowSessionName,
  kept: number,
  restarted: number
): number {
  return hookRowSessionNameReplaced(previous, incoming) ? restarted : kept
}

export function sessionNameStateStartedAt(
  previous: AgentStatusEntry | undefined,
  agent: AgentStatusEntry['agentType'],
  session: AgentStatusEntry['providerSession'],
  state: AgentStatusEntry['state'],
  hostStartedAt: number | undefined,
  updatedAt: number
): number | undefined {
  if (!previous || hostStartedAt === undefined) {
    return hostStartedAt
  }
  if (isSessionNameIdentityReplacement(previous, agent, session)) {
    return hostStartedAt <= previous.stateStartedAt ? updatedAt : hostStartedAt
  }
  // Older hosts may keep replaying A's clock after the renderer has accepted B.
  const repeatsOldSessionClock =
    previous.state === state &&
    hostStartedAt < previous.stateStartedAt &&
    previous.stateHistory.some(
      (entry) =>
        entry.startedAt === hostStartedAt &&
        isSessionNameIdentityReplacement(entry.sessionName, agent, session)
    )
  return repeatsOldSessionClock ? previous.stateStartedAt : hostStartedAt
}

export function captureSessionNameHistory(
  entry: AgentStatusEntry
): AgentStateHistoryEntry['sessionName'] {
  return {
    agentType: entry.agentType,
    providerSession: entry.providerSession ? { ...entry.providerSession } : undefined,
    terminalTitle: entry.terminalTitle,
    connectionId: entry.connectionId
  }
}

export function sessionNameHistoryEqual(
  a: AgentStateHistoryEntry['sessionName'],
  b: AgentStateHistoryEntry['sessionName']
): boolean {
  return structuralValuesEqualIgnoringUndefined(a, b)
}

export function sessionNameHistorySnapshot(history: AgentStateHistoryEntry) {
  return {
    agentType: history.sessionName?.agentType,
    providerSession: history.sessionName?.providerSession,
    terminalTitle: history.sessionName?.terminalTitle,
    connectionId: history.sessionName?.connectionId,
    orchestration: undefined,
    subagents: undefined,
    model: undefined,
    lastCompletedAssistantMessage: undefined
  }
}

export function sessionNameEntryStateStartedAt(
  previous: AgentStatusEntry | undefined,
  payload: Pick<AgentStatusEntry, 'agentType' | 'state'>,
  metadata: Parameters<typeof sessionNameIdentityReplaced>[2],
  hostStartedAt: number | undefined,
  updatedAt: number,
  resetClock: boolean
): number {
  const hostClock = metadata?.structuredHostOwned
    ? hostStartedAt
    : sessionNameStateStartedAt(
        previous,
        payload.agentType,
        metadata?.providerSession,
        payload.state,
        hostStartedAt,
        updatedAt
      )
  return (
    hostClock ??
    (resetClock
      ? updatedAt
      : previous?.state === payload.state
        ? previous.stateStartedAt
        : updatedAt)
  )
}
