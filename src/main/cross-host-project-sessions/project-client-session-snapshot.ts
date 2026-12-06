import {
  formatOrcaSessionAddress,
  isOrcaSessionId,
  parseOrcaSessionAddress
} from '../../shared/agent-session/identity/orca-session-address'
import { isProjectMailTerminalAddress } from '../../shared/cross-host-project-sessions/project-mail-address'
import {
  determineMatchSource,
  groupCrossHostProjectCatalogs
} from '../../shared/cross-host-project-sessions/project-equivalence'
import type { ProjectGroupingCatalog } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import { compareProjectSessionActivity } from '../../shared/cross-host-project-sessions/session-routing'
import {
  PROJECT_SESSION_SNAPSHOT_MAX_BYTES,
  PROJECT_SESSION_SNAPSHOT_MAX_SESSIONS,
  ProjectCollabSessionSchema,
  projectSessionMemberRef,
  projectSessionSnapshotContent,
  type ProjectCollabSession
} from '../../shared/cross-host-project-sessions/project-session-pull'
import type {
  RuntimeWorktreeAgentRow,
  RuntimeWorktreePsSummary
} from '../../shared/worktree/catalog/runtime-worktree-contracts'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readProjectMailTerminal } from './project-mail-current-workspace'

type SnapshotAgent = Pick<
  RuntimeWorktreeAgentRow,
  'address' | 'orcaSessionId' | 'paneKey' | 'hasLivePty' | 'state' | 'updatedAt' | 'agentType'
>
type SnapshotWorkspace = Pick<
  RuntimeWorktreePsSummary,
  'hostId' | 'worktreeId' | 'repoId' | 'isArchived' | 'removalRecorded'
> & {
  agents: readonly SnapshotAgent[]
}

export function projectClientSessionMatches(
  dbox: ProjectGroupingCatalog,
  mini: ProjectGroupingCatalog
) {
  const matches = new Map<
    string,
    { projectName: string; dboxMatches: ProjectCollabSession['dboxMatches'] }
  >()
  for (const { entries, displayName } of groupCrossHostProjectCatalogs([
    { ownerId: 'dbox', catalog: dbox },
    { ownerId: 'mini', catalog: mini }
  ])) {
    const dboxMembers = entries.filter((entry) => entry.ownerId === 'dbox')
    if (!dboxMembers.length) {
      continue
    }
    for (const miniMember of entries.filter((entry) => entry.ownerId === 'mini')) {
      matches.set(projectSessionMemberRef(miniMember), {
        projectName: displayName,
        dboxMatches: dboxMembers.map((dboxMember) => ({
          memberRef: projectSessionMemberRef(dboxMember),
          matchSource:
            determineMatchSource({
              entry: miniMember,
              anchorRepoInternalId: null,
              referenceProjectId: dboxMember.authoritativeProjectId,
              mergeMode: 'default'
            }) === 'project_id'
              ? 'project_id'
              : 'sidebar_name_group'
        }))
      })
    }
  }
  return matches
}

function snapshotIdentity(
  agent: SnapshotAgent,
  workspace: Pick<SnapshotWorkspace, 'hostId' | 'worktreeId'>,
  ptyRuntime: OrcaRuntimeService | undefined
): Pick<ProjectCollabSession, 'address' | 'orcaSessionId'> | undefined {
  const { address, orcaSessionId, paneKey } = agent
  const sessionId = parseOrcaSessionAddress(address)
  if (sessionId) {
    const canonical = orcaSessionId ?? sessionId
    return isOrcaSessionId(canonical) ? { address: formatOrcaSessionAddress(canonical) } : undefined
  }
  if (!address || !isProjectMailTerminalAddress(address) || !agent.hasLivePty || !ptyRuntime) {
    return undefined
  }
  const terminal = readProjectMailTerminal(ptyRuntime, ptyRuntime.getOrchestrationDb(), address)
  if (
    terminal.kind !== 'terminal' ||
    terminal.paneKey !== paneKey ||
    terminal.location.workspaceId !== workspace.worktreeId ||
    terminal.location.executionHostId !== workspace.hostId
  ) {
    return undefined
  }
  return { address, orcaSessionId: terminal.orcaSessionId ?? undefined }
}

export function buildProjectClientSessionSnapshot(
  matches: ReturnType<typeof projectClientSessionMatches>,
  workspaces: readonly SnapshotWorkspace[],
  ptyRuntime?: OrcaRuntimeService
): { sessions: ProjectCollabSession[]; moreSessions: boolean } {
  const observedMembers = new Map<string, string>()
  const ambiguousAddresses = new Set<string>()
  const candidates = new Map<string, ProjectCollabSession>()

  for (const workspace of workspaces) {
    const { hostId, repoId, agents, isArchived, removalRecorded } = workspace
    if (!hostId || isArchived || removalRecorded) {
      continue
    }
    const miniMemberRef = projectSessionMemberRef({ rawHostId: hostId, rawRepoId: repoId })
    const match = matches.get(miniMemberRef)

    for (const agent of agents) {
      const identity = snapshotIdentity(agent, workspace, ptyRuntime)
      if (!identity) {
        continue
      }
      const { address } = identity
      const previousMember = observedMembers.get(address)
      if (previousMember && previousMember !== miniMemberRef) {
        ambiguousAddresses.add(address)
      }
      observedMembers.set(address, miniMemberRef)
      if (!match || (candidates.get(address)?.updatedAt ?? -1) >= agent.updatedAt) {
        continue
      }

      const session = ProjectCollabSessionSchema.safeParse({
        miniMemberRef,
        dboxMatches: match.dboxMatches,
        ...identity,
        state: agent.state,
        updatedAt: agent.updatedAt,
        projectName: match.projectName.slice(0, 500) || undefined,
        agentType: agent.agentType?.slice(0, 500) || undefined
      })
      if (session.success) {
        candidates.set(address, session.data)
      }
    }
  }

  const ordered = [...candidates.values()]
    .filter(({ address }) => !ambiguousAddresses.has(address))
    .sort(
      (left, right) =>
        compareProjectSessionActivity(left, right) || left.address.localeCompare(right.address)
    )
  const sessions: ProjectCollabSession[] = []
  for (const session of ordered) {
    if (sessions.length === PROJECT_SESSION_SNAPSHOT_MAX_SESSIONS) {
      break
    }
    if (
      Buffer.byteLength(
        projectSessionSnapshotContent([...sessions, session], true, ptyRuntime && true),
        'utf8'
      ) <= PROJECT_SESSION_SNAPSHOT_MAX_BYTES
    ) {
      sessions.push(session)
    }
  }
  return { sessions, moreSessions: sessions.length < ordered.length }
}
