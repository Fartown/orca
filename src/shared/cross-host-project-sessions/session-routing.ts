import { parseOrcaSessionAddress } from '../agent-session/identity/orca-session-address'
import { AGENT_STATUS_STATES } from '../agent-status/contracts/agent-status-types'
import { LOCAL_EXECUTION_HOST_ID } from '../execution-host/execution-host'
import type { NamedPairedEnvironment } from './paired-server-selector'
import type { ResolvedProjectSelection } from './project-equivalence'
import { resolveSessionRoutes } from './session-routes'
import { findCallerSession } from './session-self-identity'
import type {
  CallerIdentityContext,
  ProjectSessionCommandShell,
  ProjectSessionItem,
  ProjectSessionsHostSummary,
  ProjectSessionsQueryOptions,
  ProjectSessionsResult,
  ProjectSessionsUnreachableHost,
  SshTargetSnapshot
} from './types'

const SUMMARY_MAX_CHARS = 500

function truncateSummary(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  if (!trimmed) {
    return null
  }
  return trimmed.length <= SUMMARY_MAX_CHARS
    ? trimmed
    : `${trimmed.slice(0, SUMMARY_MAX_CHARS - 1)}…`
}

export function compareProjectSessionActivity(
  a: Pick<ProjectSessionItem, 'state' | 'updatedAt'>,
  b: Pick<ProjectSessionItem, 'state' | 'updatedAt'>
): number {
  return (
    AGENT_STATUS_STATES.indexOf(a.state) - AGENT_STATUS_STATES.indexOf(b.state) ||
    b.updatedAt - a.updatedAt
  )
}

export function compareProjectSessions(a: ProjectSessionItem, b: ProjectSessionItem): number {
  return (
    compareProjectSessionActivity(a, b) ||
    a.hostId.localeCompare(b.hostId) ||
    (a.address ?? a.paneKey ?? '').localeCompare(b.address ?? b.paneKey ?? '')
  )
}

export function compareProjectSessionHosts(
  a: ProjectSessionsHostSummary,
  b: ProjectSessionsHostSummary
): number {
  return (
    Number(b.hostId === LOCAL_EXECUTION_HOST_ID) - Number(a.hostId === LOCAL_EXECUTION_HOST_ID) ||
    a.hostId.localeCompare(b.hostId)
  )
}

export function matchesProjectSessionActivity(
  { state, updatedAt }: Pick<ProjectSessionItem, 'state' | 'updatedAt'>,
  { activeOnly, sinceAfterMs }: Pick<ProjectSessionsQueryOptions, 'activeOnly' | 'sinceAfterMs'>
): boolean {
  return state !== 'done' || (!activeOnly && (sinceAfterMs == null || updatedAt >= sinceAfterMs))
}

export function buildProjectSessionsResult(args: {
  selection: ResolvedProjectSelection
  caller: CallerIdentityContext
  options: ProjectSessionsQueryOptions
  pairedEnvironments: readonly NamedPairedEnvironment[]
  sshTargets: readonly SshTargetSnapshot[]
  unreachableHosts: readonly ProjectSessionsUnreachableHost[]
  truncatedEndpointIds: ReadonlySet<string>
  commandShell: ProjectSessionCommandShell
  fetchedAt: number
}): ProjectSessionsResult {
  const {
    selection,
    caller,
    options,
    pairedEnvironments,
    sshTargets,
    unreachableHosts,
    truncatedEndpointIds,
    commandShell,
    fetchedAt
  } = args

  const sshByHostId = new Map<string, SshTargetSnapshot>(
    sshTargets.map((target) => [`ssh:${target.id}`, target])
  )
  const envById = new Map(pairedEnvironments.map((env) => [env.id, env] as const))

  const hostSummaryMap = new Map<string, ProjectSessionsHostSummary>()
  const hostRepoPathSets = new Map<string, Set<string>>()

  // Seed host summaries from matched repos so hosts with 0 active worktrees still appear.
  for (const { entry, matchSource } of selection.matchedRepos) {
    const truncated = truncatedEndpointIds.has(entry.endpointHostId)
    const existing = hostSummaryMap.get(entry.effectiveHostId)
    if (!existing) {
      const sshTarget = sshByHostId.get(entry.effectiveHostId)
      hostSummaryMap.set(entry.effectiveHostId, {
        hostId: entry.effectiveHostId,
        hostLabel: entry.hostLabel,
        environmentId: entry.environmentId,
        environmentName: entry.environmentName,
        matchSource,
        repoPaths: [entry.repo.path],
        worktrees: [],
        worktreeCount: 0,
        sessionCount: 0,
        freshness: sshTarget && !sshTarget.connected ? 'unverifiable' : 'live',
        truncated
      })
      hostRepoPathSets.set(entry.effectiveHostId, new Set([entry.repo.path]))
    } else {
      existing.truncated ||= truncated
      const paths = hostRepoPathSets.get(entry.effectiveHostId)!
      if (!paths.has(entry.repo.path)) {
        paths.add(entry.repo.path)
        existing.repoPaths.push(entry.repo.path)
      }
      if (matchSource === 'anchor') {
        existing.matchSource = 'anchor'
      }
    }
  }

  // The paired endpoint can serve the same pane identity on distinct execution hosts.
  // Rows with `parentPaneKey !== null` are preserved; nested `children` / `subagents` are NOT expanded.
  const seenSessionKeys = new Set<string>()
  const sessions: ProjectSessionItem[] = []
  const callerSession = findCallerSession(selection, caller)

  for (const { entry: wtEntry, matchSource } of selection.matchedWorktrees) {
    const wt = wtEntry.worktree
    const truncated = truncatedEndpointIds.has(wtEntry.endpointHostId)
    let hostSummary = hostSummaryMap.get(wtEntry.effectiveHostId)
    if (!hostSummary) {
      const sshTarget = sshByHostId.get(wtEntry.effectiveHostId)
      hostSummary = {
        hostId: wtEntry.effectiveHostId,
        hostLabel: wtEntry.hostLabel,
        environmentId: wtEntry.environmentId,
        environmentName: wtEntry.environmentName,
        matchSource,
        repoPaths: [wt.path],
        worktrees: [],
        worktreeCount: 0,
        sessionCount: 0,
        freshness: sshTarget && !sshTarget.connected ? 'unverifiable' : 'live',
        truncated,
        ...(wtEntry.durationMs !== undefined ? { durationMs: wtEntry.durationMs } : {})
      }
      hostSummaryMap.set(wtEntry.effectiveHostId, hostSummary)
      hostRepoPathSets.set(wtEntry.effectiveHostId, new Set([wt.path]))
    }
    hostSummary.worktrees.push({ worktreeId: wt.worktreeId, path: wt.path })
    hostSummary.worktreeCount += 1
    hostSummary.truncated ||= truncated
    if (wtEntry.durationMs !== undefined && hostSummary.durationMs === undefined) {
      hostSummary.durationMs = wtEntry.durationMs
    }
    if ((wt.unverifiableTerminalCount ?? 0) > 0) {
      hostSummary.freshness = 'unverifiable'
    }

    for (const agent of wt.agents) {
      if (!matchesProjectSessionActivity(agent, options)) {
        continue
      }

      const stableIdentity = agent.address ?? agent.paneKey
      const dedupeKey = `${wtEntry.effectiveHostKey}\0${stableIdentity}`
      if (seenSessionKeys.has(dedupeKey)) {
        continue
      }
      seenSessionKeys.add(dedupeKey)

      const livenessEvidence =
        agent.hasLivePty || agent.structuredHostOwned ? 'live' : 'unverifiable'
      const address = agent.address?.trim() || null
      const orcaSessionId = agent.orcaSessionId?.trim() || parseOrcaSessionAddress(address) || null
      const isSelf = callerSession?.entry === wtEntry && callerSession.agent === agent

      const routeInfo = resolveSessionRoutes({
        address,
        orcaSessionId,
        effectiveHostId: wtEntry.effectiveHostId,
        environmentId: wtEntry.environmentId,
        environmentName: wtEntry.environmentName,
        unsavedRemote: wtEntry.unsavedRemote,
        minimal: options.minimal,
        ...(caller.localEnvironmentExplicit ? { localEnvironmentExplicit: true } : {}),
        pairedEnvironments,
        envById
      })

      sessions.push({
        hostId: wtEntry.effectiveHostId,
        hostLabel: wtEntry.hostLabel,
        environmentId: wtEntry.environmentId,
        environmentName: wtEntry.environmentName,
        matchSource,
        worktreeId: wt.worktreeId,
        branch: wt.branch || null,
        path: wt.path || null,
        address,
        orcaSessionId,
        paneKey: agent.paneKey || null,
        parentPaneKey: agent.parentPaneKey ?? null,
        agentType: agent.agentType ?? null,
        state: agent.state,
        conversationName: agent.conversationName?.trim() || agent.displayName?.trim() || null,
        taskTitle: agent.taskTitle?.trim() || null,
        prompt: options.minimal ? null : truncateSummary(agent.prompt),
        lastAssistantMessage: options.minimal ? null : truncateSummary(agent.lastAssistantMessage),
        updatedAt: agent.updatedAt,
        isSelf,
        livenessEvidence,
        reachableForMail: routeInfo.reachableForMail,
        unreachableReason: routeInfo.unreachableReason,
        workerOwnership: 'unverified',
        commandShell,
        mailRoute: routeInfo.mailRoute,
        readRoute: routeInfo.readRoute,
        mailCommand: null,
        readCommand: null
      })
      hostSummary.sessionCount += 1
    }
  }

  return {
    project: selection.project,
    hosts: [...hostSummaryMap.values()].sort(compareProjectSessionHosts),
    sessions: sessions.sort(compareProjectSessions),
    unreachableHosts: [...unreachableHosts],
    partial: truncatedEndpointIds.size > 0 || unreachableHosts.length > 0,
    fetchedAt
  }
}
