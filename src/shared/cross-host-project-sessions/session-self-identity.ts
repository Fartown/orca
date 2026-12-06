import { parseOrcaSessionAddress } from '../agent-session/identity/orca-session-address'
import { normalizeRuntimePathForComparison } from '../file-access/cross-platform-path'
import type { RuntimeWorktreeAgentRow } from '../worktree/catalog/runtime-worktree-contracts'
import type { ResolvedProjectSelection, ScopedWorktreeEntry } from './project-selectors'
import type { CallerIdentityContext } from './types'

type SessionIdentity = {
  address: string | null
  sessionId: string | null
  paneKey: string | null
}

type SessionOccurrence = {
  entry: ScopedWorktreeEntry
  agent: RuntimeWorktreeAgentRow
}

function normalizeSessionId(raw: string | null | undefined): string | null {
  const id = raw?.trim()
  return id ? (parseOrcaSessionAddress(id) ?? id) : null
}

function rowIdentity(agent: RuntimeWorktreeAgentRow): SessionIdentity {
  const address = agent.address?.trim() || null
  return {
    address,
    sessionId: normalizeSessionId(agent.orcaSessionId) ?? parseOrcaSessionAddress(address),
    paneKey: agent.paneKey?.trim() || null
  }
}

function matchingIdentityRank(candidate: SessionIdentity, proof: SessionIdentity): number {
  if (proof.address && candidate.address === proof.address) {
    return 3
  }
  if (proof.sessionId && candidate.sessionId === proof.sessionId) {
    return 2
  }
  if (proof.paneKey && candidate.paneKey === proof.paneKey) {
    return 1
  }
  return 0
}

function findUniqueSession(
  worktrees: readonly ScopedWorktreeEntry[],
  proof: SessionIdentity
): SessionOccurrence | null {
  let match: SessionOccurrence | null = null
  let bestRank = 0
  for (const entry of worktrees) {
    for (const agent of entry.worktree.agents) {
      const rank = matchingIdentityRank(rowIdentity(agent), proof)
      if (rank > bestRank) {
        match = { entry, agent }
        bestRank = rank
      } else if (rank === bestRank) {
        match = null
      }
    }
  }
  return match
}

export function findCallerSession(
  selection: ResolvedProjectSelection,
  caller: CallerIdentityContext
): SessionOccurrence | null {
  const callerProof = {
    address: caller.terminalHandle?.trim() || null,
    sessionId: normalizeSessionId(caller.agentSessionId),
    paneKey: caller.paneKey?.trim() || null
  }
  if (caller.isRemote || (!callerProof.address && !callerProof.sessionId && !callerProof.paneKey)) {
    return null
  }
  const original = findUniqueSession(selection.callerWorktrees, callerProof)
  if (!original) {
    return null
  }
  const foldedHost = selection.fold.foldedToHostId.get(original.entry.rawHostId)
  if (!foldedHost) {
    return original
  }

  const originalPath = normalizeRuntimePathForComparison(original.entry.worktree.path)
  const foldedWorktrees = selection.matchedWorktrees.flatMap(({ entry }) =>
    entry.rawHostId === foldedHost &&
    normalizeRuntimePathForComparison(entry.worktree.path) === originalPath
      ? [entry]
      : []
  )
  const proof = rowIdentity(original.agent)
  return findUniqueSession(foldedWorktrees, {
    ...proof,
    paneKey: proof.address || proof.sessionId ? null : proof.paneKey
  })
}
