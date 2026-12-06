import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import type { ProjectClientSessionsListResult } from '../../shared/cross-host-project-sessions/project-client-sessions-list'
import {
  encodeHostProjectSelector,
  type ResolvedProjectSelection
} from '../../shared/cross-host-project-sessions/project-equivalence'
import {
  compareProjectSessionHosts,
  compareProjectSessions,
  matchesProjectSessionActivity
} from '../../shared/cross-host-project-sessions/session-routing'
import type {
  ProjectSessionItem,
  ProjectSessionsQueryOptions,
  ProjectSessionsResult
} from '../../shared/cross-host-project-sessions/types'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId
} from '../../shared/execution-host/execution-host'
import { errorCodeOf, type ProjectSessionsRpcClient } from './project-sessions-primary-probe'

type CatalogMember = {
  endpointHostId: string
  rawHostId: string
  rawRepoId: string
}

function isPrimaryMember(entry: CatalogMember): boolean {
  const host = parseExecutionHostId(entry.rawHostId)
  return (
    entry.endpointHostId === LOCAL_EXECUTION_HOST_ID && host !== null && host.kind !== 'runtime'
  )
}

function selectClientSessionAnchor(
  selection: ResolvedProjectSelection,
  projectSelector: string | null | undefined
): CatalogMember | undefined {
  const { anchorWorktreeId, anchorRawHostId, callerWorktrees, matchedRepos } = selection
  if (anchorRawHostId) {
    return (
      callerWorktrees.find(
        (entry) =>
          entry.worktree.worktreeId === anchorWorktreeId &&
          entry.rawHostId === anchorRawHostId &&
          isPrimaryMember(entry)
      ) ??
      matchedRepos.find(
        ({ entry, matchSource }) =>
          matchSource === 'anchor' && entry.rawHostId === anchorRawHostId && isPrimaryMember(entry)
      )?.entry
    )
  }
  const selector = projectSelector?.trim()
  if (!selector) {
    return undefined
  }
  const primaryRepos = matchedRepos.filter(({ entry }) => isPrimaryMember(entry))
  if (primaryRepos.length <= 1) {
    return primaryRepos[0]?.entry
  }
  const exact = primaryRepos.find(
    ({ entry }) =>
      entry.rawProjectId === selector ||
      encodeHostProjectSelector(entry.effectiveHostId, entry.rawProjectId) === selector
  )
  return (
    exact ??
    primaryRepos.find(({ matchSource }) => matchSource === 'project_id') ??
    primaryRepos.find(({ matchSource }) => matchSource !== 'loose_name')
  )?.entry
}

export async function appendPairedClientSessions(args: {
  client: ProjectSessionsRpcClient
  selection: ResolvedProjectSelection
  options: ProjectSessionsQueryOptions
  result: ProjectSessionsResult
  deadlineMs: number
  commandShell: ProjectSessionItem['commandShell']
}): Promise<void> {
  const { client, selection, options, result, deadlineMs, commandShell } = args
  if (client.isRemote) {
    return
  }
  const anchor = selectClientSessionAnchor(selection, options.projectSelector)
  const timeoutMs = deadlineMs - Date.now()
  if (!anchor || timeoutMs <= 0) {
    return
  }

  let clients: ProjectClientSessionsListResult['clients']
  try {
    const response = await client.call<ProjectClientSessionsListResult>(
      'projectSessions.listClientSessions',
      { repoId: anchor.rawRepoId, executionHostId: anchor.rawHostId },
      { deadlineMs, timeoutMs, skipUsageRecord: true }
    )
    clients = response.result.clients
  } catch (error) {
    const code = errorCodeOf(error)
    if (code === 'method_not_found' || code === 'project_session_local_workspace_required') {
      return
    }
    result.unreachableHosts.push({
      hostId: 'local:project-clients',
      hostLabel: 'Paired client catalog',
      environmentId: null,
      environmentName: null,
      freshness: 'unverifiable',
      reason: code === 'runtime_timeout' ? 'timeout' : 'project_catalog_incomplete',
      message: 'Could not read paired client sessions for this project.'
    })
    result.partial = true
    return
  }

  const strict = options.mergeMode === 'strict_project_id'
  for (const peer of clients) {
    if (strict && peer.matchSource !== 'project_id') {
      continue
    }
    const host = {
      hostId: `client:${peer.installationId}`,
      hostLabel: 'Paired client',
      environmentId: null,
      environmentName: null
    }
    if (peer.status === 'stale_offline') {
      result.unreachableHosts.push({
        ...host,
        freshness: 'unverifiable',
        reason: 'offline',
        lastSeenAt: peer.receivedAt,
        message: 'This paired client is offline.'
      })
      result.partial = true
      continue
    }
    const visibleSessions = peer.sessions.filter(
      (session) =>
        (!strict || session.matchSource === 'project_id') &&
        matchesProjectSessionActivity(session, options)
    )
    for (const session of visibleSessions) {
      result.sessions.push({
        ...host,
        matchSource: session.matchSource,
        worktreeId: null,
        branch: null,
        path: null,
        address: session.address,
        orcaSessionId: parseOrcaSessionAddress(session.address) ?? session.orcaSessionId ?? null,
        paneKey: null,
        parentPaneKey: null,
        agentType: session.agentType ?? null,
        state: session.state,
        conversationName: session.conversationName ?? null,
        taskTitle: session.taskTitle ?? null,
        prompt: null,
        lastAssistantMessage: null,
        updatedAt: session.updatedAt,
        isSelf: false,
        livenessEvidence: 'unverifiable',
        reachableForMail: peer.takesProjectMail === true,
        unreachableReason: null,
        workerOwnership: 'unverified',
        commandShell,
        mailRoute: peer.takesProjectMail
          ? { kind: 'paired_client', onClient: host.hostId, to: session.address }
          : null,
        readRoute: null,
        mailCommand: null,
        readCommand: null
      })
    }
    result.hosts.push({
      ...host,
      matchSource: peer.matchSource,
      repoPaths: [],
      worktrees: [],
      worktreeCount: 0,
      sessionCount: visibleSessions.length,
      freshness: 'live',
      truncated: peer.moreSessions,
      moreSessions: peer.moreSessions,
      lastSeenAt: peer.receivedAt
    })
    result.partial ||= peer.moreSessions
  }
  if (clients.length > 0) {
    result.hosts.sort(compareProjectSessionHosts)
    result.sessions.sort(compareProjectSessions)
  }
}
