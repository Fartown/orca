import os from 'node:os'
import {
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId
} from '../../shared/execution-host/execution-host'
import { projectHostSetupProjectionFromRepos } from '../../shared/project/host-setup/project-host-setup-projection'
import type { ProjectGroup } from '../../shared/project/groups/project-group-types'
import type { Project, ProjectHostSetup } from '../../shared/project/project-types'
import { publicKeyFromBase64 } from '../../shared/remote-runtime/e2ee/node/e2ee-crypto'
import { sameHostKeyB64 } from '../../shared/remote-runtime/host-catalog/runtime-environment-host-key-match'
import type {
  KnownRuntimeEnvironment,
  PersistedRuntimeEnvironment
} from '../../shared/remote-runtime/host-catalog/runtime-environments'
import { resolveEnvironmentFromStore } from '../../shared/remote-runtime/host-store/runtime-environment-selection'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeStatus } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { Repo } from '../../shared/repository/repo-types'
import type { RuntimeWorktreePsResult } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import { formatUnsavedRemoteHostId } from '../../shared/cross-host-project-sessions/paired-server-selector'
import type {
  HostCatalogSnapshot,
  ProjectSessionsUnreachableHost,
  ProjectSessionsUnreachableReason,
  SshTargetSnapshot
} from '../../shared/cross-host-project-sessions/types'
import { RuntimeClientError, type RuntimeCallOptions } from '../runtime/connection/types'
import { errorMessage } from '../../shared/errors/error-message'

export type ProjectSessionsRpcClient = {
  readonly userDataPath: string
  readonly isRemote: boolean
  readonly environmentSelector: string | null
  call<TResult>(
    method: string,
    params?: unknown,
    options?: RuntimeCallOptions
  ): Promise<RuntimeRpcSuccess<TResult>>
  getResolvedRemotePublicKeyB64?: () => Promise<string | null>
}

export function errorCodeOf(error: unknown): string | null {
  if (error instanceof RuntimeClientError) {
    return error.code
  }
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return error.code
  }
  return null
}

export function errorMessageOf(error: unknown): string {
  return errorMessage(error)
}

export function incompleteProjectCatalog(
  snapshot: Pick<
    HostCatalogSnapshot,
    'endpointHostId' | 'hostLabel' | 'environmentId' | 'environmentName'
  >,
  failedMethods: ReadonlySet<string>
): ProjectSessionsUnreachableHost | undefined {
  if (failedMethods.size === 0) {
    return undefined
  }
  return {
    hostId: snapshot.endpointHostId,
    hostLabel: snapshot.hostLabel,
    environmentId: snapshot.environmentId,
    environmentName: snapshot.environmentName,
    freshness: 'unverifiable',
    reason: 'project_catalog_incomplete',
    message: `Could not read parts of the project catalog (${[...failedMethods].sort().join(', ')}).`
  }
}

export function classifyRemoteFailureReason(
  error: unknown,
  timedOut: boolean
): ProjectSessionsUnreachableReason {
  if (timedOut) {
    return 'timeout'
  }
  const code = errorCodeOf(error)
  if (
    code === 'runtime_timeout' ||
    code === 'timeout' ||
    (error instanceof Error && error.name === 'AbortError')
  ) {
    return 'timeout'
  }
  if (
    code === 'unauthorized' ||
    code === 'auth_revoked' ||
    code === 'forbidden' ||
    code === 'pairing_revoked'
  ) {
    return 'auth_revoked'
  }
  if (code === 'incompatible_runtime' || code === 'method_not_found') {
    return 'incompatible_runtime'
  }
  return 'offline'
}

function requirePrimaryReply<T>(reply: Promise<RuntimeRpcSuccess<T>>, description: string) {
  return reply
    .then((response) => response.result)
    .catch((error: unknown) => {
      throw new RuntimeClientError(
        'runtime_unavailable',
        `Failed to read ${description} from primary Orca runtime: ${errorMessageOf(error)}`
      )
    })
}

function findUniquePairedEnvironment(
  environments: readonly PersistedRuntimeEnvironment[],
  publicKeyB64: string
): PersistedRuntimeEnvironment | undefined {
  const matches = environments.filter((env) =>
    env.endpoints.some((endpoint) => sameHostKeyB64(endpoint.publicKeyB64, publicKeyB64))
  )
  return matches.length === 1 ? matches[0] : undefined
}

export type PrimaryProbe = {
  client: ProjectSessionsRpcClient
  primaryDeadlineMs: number
  signal: AbortSignal
  now: () => number
  savedEnvironments: Promise<readonly KnownRuntimeEnvironment[]>
}

export function primaryCallOptions({
  primaryDeadlineMs,
  signal,
  now
}: PrimaryProbe): RuntimeCallOptions {
  return {
    timeoutMs: Math.max(1, Math.floor(primaryDeadlineMs - now())),
    deadlineMs: primaryDeadlineMs,
    signal,
    skipUsageRecord: true
  }
}

export async function fetchPrimaryCatalogAndWorktrees(
  args: PrimaryProbe & {
    limit: number
    sshTargets: Promise<SshTargetSnapshot[] | null>
  }
): Promise<{
  snapshot: HostCatalogSnapshot
  sshTargets: SshTargetSnapshot[]
  unreachableHosts: ProjectSessionsUnreachableHost[]
}> {
  const { client, limit, now } = args
  const startedAt = now()

  const failedMethods = new Set<string>()
  const readCatalog = <T>(method: string): Promise<T | null> =>
    client.call<T>(method, undefined, primaryCallOptions(args)).then(
      (response) => response.result,
      (error: unknown) => {
        if (errorCodeOf(error) !== 'method_not_found') {
          failedMethods.add(method)
        }
        return null
      }
    )

  const [
    repoResult,
    psResult,
    projectRes,
    setupRes,
    groupRes,
    statusRes,
    sshTargets,
    savedEnvironments
  ] = await Promise.all([
    requirePrimaryReply(
      client.call<{ repos: Repo[] }>('repo.list', undefined, primaryCallOptions(args)),
      'repositories'
    ),
    requirePrimaryReply(
      client.call<RuntimeWorktreePsResult>('worktree.ps', { limit }, primaryCallOptions(args)),
      'sessions'
    ),
    readCatalog<{ projects: Project[] }>('project.list'),
    readCatalog<{ setups: ProjectHostSetup[] }>('projectHostSetup.list'),
    readCatalog<{ groups: ProjectGroup[] }>('projectGroup.list'),
    client
      .call<Partial<RuntimeStatus>>('status.get', undefined, primaryCallOptions(args))
      .then((r) => r.result)
      .catch(() => null),
    args.sshTargets,
    args.savedEnvironments
  ])

  const repos = repoResult.repos ?? []
  const projection =
    projectRes?.projects && setupRes?.setups
      ? { projects: projectRes.projects, setups: setupRes.setups }
      : projectHostSetupProjectionFromRepos(repos)

  let endpointHostId: string = LOCAL_EXECUTION_HOST_ID
  let environmentId: string | null = null
  let environmentName: string | null = null
  let unsavedRemote = false
  let hostLabel =
    statusRes?.machineName?.trim() || (client.isRemote ? 'Remote server' : os.hostname())

  if (client.isRemote) {
    let saved: PersistedRuntimeEnvironment | undefined
    if (client.environmentSelector) {
      try {
        saved = resolveEnvironmentFromStore(
          { environments: [...savedEnvironments] },
          client.environmentSelector
        )
      } catch {
        environmentId = client.environmentSelector
        environmentName = client.environmentSelector
      }
    } else {
      const publicKeyB64 = (await client.getResolvedRemotePublicKeyB64?.())?.trim()
      if (publicKeyB64) {
        // Required RPCs above authenticated this key before it can name a saved peer.
        publicKeyFromBase64(publicKeyB64)
        saved = findUniquePairedEnvironment(savedEnvironments, publicKeyB64)
      }
      if (!saved) {
        unsavedRemote = true
        endpointHostId = publicKeyB64 ? formatUnsavedRemoteHostId(publicKeyB64) : 'remote:unsaved'
      }
    }
    if (saved) {
      environmentId = saved.id
      environmentName = saved.name
      hostLabel = saved.name || hostLabel
    }
    if (environmentId) {
      endpointHostId = toRuntimeExecutionHostId(environmentId)
    }
  }

  const snapshot: HostCatalogSnapshot = {
    endpointHostId,
    hostLabel,
    environmentId,
    environmentName,
    unsavedRemote,
    repos,
    projects: [...projection.projects],
    setups: [...projection.setups],
    projectGroups: groupRes?.groups ?? [],
    worktrees: psResult.worktrees ?? [],
    truncated: Boolean(psResult.truncated),
    durationMs: Math.max(0, Math.round(now() - startedAt))
  }
  const unreachableHosts: ProjectSessionsUnreachableHost[] = []
  if (!sshTargets) {
    unreachableHosts.push({
      hostId: `ssh-catalog:${endpointHostId}`,
      hostLabel: `SSH target catalog on ${hostLabel}`,
      environmentId,
      environmentName,
      freshness: 'unverifiable',
      reason: 'ssh_catalog_unavailable',
      message: 'Could not read SSH targets from this Orca runtime.'
    })
  }
  const catalogFailure = incompleteProjectCatalog(snapshot, failedMethods)
  if (catalogFailure) {
    unreachableHosts.push(catalogFailure)
  }
  return { snapshot, sshTargets: sshTargets ?? [], unreachableHosts }
}
