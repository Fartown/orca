import type { AgentStatusState } from '../agent-status/contracts/agent-status-types'
import type { ExecutionHostId } from '../execution-host/execution-host'
import type { ManagedOrcadEnvironmentSummary } from '../execution-host/managed-orcad-execution-host'
import type { ProjectGroup } from '../project/groups/project-group-types'
import type { Project, ProjectHostSetup } from '../project/project-types'
import type { SshConnectionState } from '../remote-runtime/ssh/ssh-types'
import type { Repo } from '../repository/repo-types'
import type { RuntimeWorktreePsSummary } from '../worktree/catalog/runtime-worktree-contracts'

export type ProjectSessionsMatchSource =
  | 'anchor'
  | 'project_id'
  | 'sidebar_name_group'
  | 'loose_name'

export type ProjectSessionsMergeMode = 'default' | 'strict_project_id' | 'loose_name'

export type ProjectSessionsUnreachableReason =
  | 'offline'
  | 'timeout'
  | 'budget_exhausted'
  | 'auth_revoked'
  | 'ssh_disconnected'
  | 'environment_store_unavailable'
  | 'ssh_catalog_unavailable'
  | 'project_catalog_incomplete'
  | 'incompatible_runtime'

export type ProjectSessionCommandShell =
  | 'posix'
  | 'powershell'
  | 'cmd'
  | 'unknown_win32'
  | 'unknown'

export type ProjectSessionMailRoute =
  | { kind: 'local'; to: string; environment?: 'local' }
  | { kind: 'paired_server'; on: string; environmentId: string; to: string }
  | { kind: 'paired_client'; onClient: string; to: string }
  | { kind: 'unsaved_remote'; to: string; executableHere: false }

export type ProjectSessionReadRoute =
  | { kind: 'terminal'; environment?: string; terminal: string; limit: number }
  | { kind: 'agent'; environment?: string; id: string; limit: number }

export type ProjectSessionLivenessEvidence = 'live' | 'unverifiable' | 'exited'

export type ProjectSessionUnreachableMailReason =
  | 'no_address'
  | 'exited'
  | 'unsaved_remote_environment'

export type ProjectSessionItem = {
  hostId: string
  hostLabel: string
  environmentId: string | null
  environmentName: string | null
  matchSource: ProjectSessionsMatchSource
  worktreeId: string | null
  branch: string | null
  path: string | null
  address: string | null
  orcaSessionId: string | null
  paneKey: string | null
  parentPaneKey: string | null
  agentType: string | null
  state: AgentStatusState
  conversationName: string | null
  taskTitle: string | null
  prompt: string | null
  lastAssistantMessage: string | null
  updatedAt: number
  isSelf: boolean
  livenessEvidence: ProjectSessionLivenessEvidence
  reachableForMail: boolean
  unreachableReason: ProjectSessionUnreachableMailReason | null
  workerOwnership: 'unverified'
  commandShell: ProjectSessionCommandShell
  mailRoute: ProjectSessionMailRoute | null
  readRoute: ProjectSessionReadRoute | null
  mailCommand: string | null
  readCommand: string | null
}

export type ProjectSessionsAmbiguousCandidate = {
  projectSelector: string
  projectId: string | null
  displayName: string
  hostIds: string[]
}

export type ProjectSessionsHostSummary = {
  hostId: string
  hostLabel: string
  environmentId: string | null
  environmentName: string | null
  matchSource: ProjectSessionsMatchSource
  repoPaths: string[]
  worktrees: { worktreeId: string; path: string }[]
  worktreeCount: number
  sessionCount: number
  freshness: 'live' | 'unverifiable'
  truncated: boolean
  moreSessions?: boolean
  lastSeenAt?: number
  durationMs?: number
}

export type ProjectSessionsUnreachableHost = {
  hostId: string
  hostLabel: string
  environmentId: string | null
  environmentName: string | null
  freshness: 'unverifiable'
  reason: ProjectSessionsUnreachableReason
  lastSeenAt?: number
  durationMs?: number
  message: string
}

export type ProjectSessionsResult = {
  project: {
    projectSelector: string
    projectId: string | null
    displayName: string
    mergeMode: ProjectSessionsMergeMode
  }
  hosts: ProjectSessionsHostSummary[]
  sessions: ProjectSessionItem[]
  unreachableHosts: ProjectSessionsUnreachableHost[]
  partial: boolean
  fetchedAt: number
}

export type SshTargetSnapshot = {
  id: string
  name: string
  connected: boolean | null
  remotePlatform?: string | null
  managedServer?: boolean
  state?: Pick<SshConnectionState, 'managedServer'> | null
}

export type HostCatalogSnapshot = {
  /** Logical endpoint id: 'local', 'runtime:<envId>', or 'remote:key:<pubkeyHash16>'. */
  endpointHostId: string
  hostLabel: string
  environmentId: string | null
  environmentName: string | null
  /** True when queried via --pairing-code with no saved environment. */
  unsavedRemote?: boolean
  repos: Repo[]
  projects: Project[]
  setups: ProjectHostSetup[]
  projectGroups: ProjectGroup[]
  worktrees: RuntimeWorktreePsSummary[]
  truncated: boolean
  durationMs?: number
}

export type PairedEnvironmentDescriptor = ManagedOrcadEnvironmentSummary & {
  id: string
  name: string
}

export type CallerIdentityContext = {
  cwd: string
  isRemote: boolean
  localEnvironmentExplicit?: boolean
  callerExecutionHostId: ExecutionHostId
  callerWorkspaceIds: readonly string[]
  wslDistro?: string | null
  terminalHandle?: string | null
  agentSessionId?: string | null
  paneKey?: string | null
}

export type ProjectSessionsQueryOptions = {
  projectSelector?: string | null
  mergeMode: ProjectSessionsMergeMode
  activeOnly: boolean
  sinceAfterMs?: number | null
  minimal: boolean
}
