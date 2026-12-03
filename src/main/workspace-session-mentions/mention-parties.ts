import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { MentionSource } from '../../shared/workspace-session-mentions/contracts'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import {
  structuredAgentSessionPaneKey,
  structuredAgentSessionTabId
} from '../../shared/agent-session/view/structured-agent-session-projection'
import { structuredAgentSessionIdFromTabId } from '../../shared/agent-session/view/structured-agent-session-tab-id'
import { parsePaneKey } from '../../shared/workspace-layout/stable-pane-id'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { structuredSessionMailReach } from '../runtime/orchestration/mailbox/routing/structured-session-mail-address'
import { resolveOrcaSessionParty } from '../runtime/orchestration/addressing/orchestration-party'

export const mentionPartySchema = lazyZodSchema(() =>
  z.object({
    sessionId: z.string(),
    worktreeId: z.string(),
    host: z.string(),
    address: z.string(),
    paneKey: z.string(),
    generation: z.string().nullable(),
    title: z.string()
  })
)
export type MentionParty = z.infer<typeof mentionPartySchema>
export type OpenMentionParty = MentionParty & { agent: string; state: string; updatedAt: number }

export function partyBinding(party: MentionParty): string {
  // A /clear successor changes the pane and keeps the root's mailbox.
  return JSON.stringify([
    party.worktreeId,
    party.host,
    party.sessionId,
    party.address,
    party.generation,
    party.generation ? party.paneKey : null
  ])
}

function chatParty(
  runtime: OrcaRuntimeService,
  worktreeId: string,
  id: string
): OpenMentionParty | null {
  if (!isOrcaSessionId(id)) {
    return null
  }
  const store = readAgentSessionRecordStore()
  const record = store?.getRecord(id)
  if (!store || !record || record.location.workspaceId !== worktreeId) {
    return null
  }
  const db = runtime.getOrchestrationDb()
  const reach = structuredSessionMailReach(store, record, db)
  if (reach.kind !== 'reachable' || reach.session.location.workspaceId !== worktreeId) {
    return null
  }
  const live = reach.session
  const party = resolveOrcaSessionParty(id, db, store)
  return {
    worktreeId,
    host: live.location.wslDistro
      ? `wsl:${live.location.wslDistro}`
      : live.location.executionHostId,
    sessionId: party.orcaSessionId,
    paneKey: structuredAgentSessionPaneKey(
      structuredAgentSessionTabId(live.sessionId),
      live.sessionId
    ),
    address: party.address,
    generation: null,
    title: live.conversationName || live.provider,
    agent: live.provider,
    state: 'done',
    updatedAt: live.updatedAt
  }
}

type TerminalPartyRuntime = Pick<
  OrcaRuntimeService,
  | 'getOrchestrationDispatchAuthority'
  | 'getTerminalHandleForPaneKey'
  | 'readAgentStatusOfPanes'
  | 'hasTerminalReplyCredential'
>

function terminalPartyAtAddress(
  runtime: TerminalPartyRuntime,
  worktreeId: string,
  address: string
): OpenMentionParty | null {
  const authority = runtime.getOrchestrationDispatchAuthority(address)
  const paneKey = authority?.paneKey
  if (
    !paneKey ||
    !authority.ptyId ||
    !authority.processIncarnation ||
    authority.worktreeId !== worktreeId ||
    !runtime.hasTerminalReplyCredential(authority)
  ) {
    return null
  }
  const row = runtime
    .readAgentStatusOfPanes([paneKey])
    .find(
      (row) =>
        row.paneKey === paneKey &&
        row.worktreeId === worktreeId &&
        row.orcaSessionId &&
        !row.structuredHost &&
        !row.restoredUnconfirmed &&
        !row.paneSleep &&
        !row.sessionBoundary &&
        (!row.terminalHandle || row.terminalHandle === address)
    )
  if (!row?.orcaSessionId || !row.agentType) {
    return null
  }
  return {
    worktreeId,
    host: authority.hostScope.kind === 'wsl' ? `wsl:${authority.hostScope.distro}` : 'local',
    sessionId: row.orcaSessionId,
    address,
    paneKey,
    generation: authority.processIncarnation,
    title: row.agentType,
    agent: row.agentType,
    state: row.state,
    updatedAt: row.receivedAt
  }
}

function terminalMentionParty(
  runtime: TerminalPartyRuntime,
  worktreeId: string,
  paneKey: string
): OpenMentionParty | null {
  const address = runtime.getTerminalHandleForPaneKey(paneKey)
  const current = address && terminalPartyAtAddress(runtime, worktreeId, address)
  return current && current.paneKey === paneKey ? current : null
}

export function storedTerminalMentionParty(
  runtime: TerminalPartyRuntime,
  saved: MentionParty
): OpenMentionParty | null {
  const current = terminalPartyAtAddress(runtime, saved.worktreeId, saved.address)
  if (!current) {
    return null
  }
  if (current.paneKey !== saved.paneKey) {
    // A tab move retains the durable layout leaf on the same authenticated PTY incarnation.
    const savedLeaf = parsePaneKey(saved.paneKey)?.leafId
    if (!savedLeaf || savedLeaf !== parsePaneKey(current.paneKey)?.leafId) {
      return null
    }
  }
  return partyBinding({ ...saved, paneKey: current.paneKey }) === partyBinding(current)
    ? current
    : null
}

export function findMentionParty(
  runtime: OrcaRuntimeService,
  source: MentionSource
): OpenMentionParty | null {
  const { worktreeId, terminal, sessionId } = source
  const paneKey = source.paneKey ?? (terminal ? runtime.getTerminalPaneKey(terminal) : null)
  const chatId = paneKey && structuredAgentSessionIdFromTabId(parsePaneKey(paneKey)?.tabId ?? '')
  const party = chatId
    ? chatParty(runtime, worktreeId, chatId)
    : paneKey
      ? terminalMentionParty(runtime, worktreeId, paneKey)
      : sessionId
        ? chatParty(runtime, worktreeId, sessionId)
        : null
  if (
    !party ||
    (terminal && terminal !== party.address) ||
    (sessionId &&
      sessionId !== party.sessionId &&
      sessionId !== chatId &&
      party.generation === null &&
      chatParty(runtime, worktreeId, sessionId)?.sessionId !== party.sessionId) ||
    (sessionId && party.generation !== null && sessionId !== party.sessionId) ||
    (paneKey && paneKey !== party.paneKey)
  ) {
    return null
  }
  return party
}

export function currentMentionParty(
  runtime: OrcaRuntimeService,
  saved: MentionParty
): OpenMentionParty | null {
  const current =
    saved.generation === null
      ? chatParty(runtime, saved.worktreeId, saved.sessionId)
      : terminalMentionParty(runtime, saved.worktreeId, saved.paneKey)
  return current && partyBinding(current) === partyBinding(saved) ? current : null
}

export async function openMentionParties(
  runtime: OrcaRuntimeService,
  worktreeId: string
): Promise<OpenMentionParty[]> {
  const ps = await runtime.getWorktreePs(10_000, true, false, worktreeId)
  const parties = new Map<string, OpenMentionParty>()
  for (const workspace of ps.worktrees) {
    if (workspace.worktreeId !== worktreeId || workspace.isArchived) {
      continue
    }
    for (const row of workspace.agents) {
      const party = findMentionParty(runtime, {
        worktreeId,
        paneKey: row.paneKey,
        sessionId: row.orcaSessionId
      })
      if (party) {
        parties.set(partyBinding(party), {
          ...party,
          title: row.conversationName ?? row.displayName ?? row.taskTitle ?? party.title,
          state: row.state,
          updatedAt: row.updatedAt
        })
      }
    }
  }
  // A newly opened chat can have a tab before it has produced its first status.
  for (const id of readAgentSessionRecordStore()?.listVisibleSessionIds?.() ?? []) {
    const party = chatParty(runtime, worktreeId, id)
    if (party && !parties.has(partyBinding(party))) {
      parties.set(partyBinding(party), party)
    }
  }
  return [...parties.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}
