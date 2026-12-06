import {
  getRepoExecutionHostId,
  toRuntimeExecutionHostId,
  toSshExecutionHostId
} from '../../shared/execution-host/execution-host'
import type { PersistedRuntimeEnvironment } from '../../shared/remote-runtime/host-catalog/runtime-environments'
import type { RuntimeRpcResponse } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { Repo } from '../../shared/repository/repo-types'
import { fetchPairedServerCatalog } from '../../shared/sidebar-list/catalog/paired-server-catalog'
import type { RuntimeWorktreePsResult } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import type {
  HostCatalogSnapshot,
  ProjectSessionsUnreachableHost,
  SshTargetSnapshot
} from '../../shared/cross-host-project-sessions/types'
import { RuntimeClientError, type RuntimeCallOptions } from '../runtime/connection/types'
import {
  classifyRemoteFailureReason,
  errorCodeOf,
  errorMessageOf,
  incompleteProjectCatalog,
  type ProjectSessionsRpcClient
} from './project-sessions-primary-probe'

function wrapRpcCallAsResponse(
  client: ProjectSessionsRpcClient,
  callOptions: RuntimeCallOptions
): (method: string) => Promise<RuntimeRpcResponse<unknown>> {
  return async (method: string): Promise<RuntimeRpcResponse<unknown>> => {
    try {
      return await client.call<unknown>(method, undefined, callOptions)
    } catch (error) {
      const code = errorCodeOf(error) ?? 'runtime_unavailable'
      return {
        id: '',
        ok: false,
        error: { code, message: errorMessageOf(error) }
      }
    }
  }
}

export async function fetchSinglePairedServer(args: {
  env: PersistedRuntimeEnvironment
  createClient: () => ProjectSessionsRpcClient
  limit: number
  perHostTimeoutMs: number
  pairedDeadlineMs: number
  signal: AbortSignal
  now: () => number
}): Promise<
  | { ok: true; snapshot: HostCatalogSnapshot; unreachable?: ProjectSessionsUnreachableHost }
  | { ok: false; unreachable: ProjectSessionsUnreachableHost }
> {
  const { env, createClient, limit, perHostTimeoutMs, pairedDeadlineMs, signal, now } = args
  const startedAt = now()
  const hostId = toRuntimeExecutionHostId(env.id)
  const budgetRemaining = Math.floor(pairedDeadlineMs - startedAt)
  if (budgetRemaining <= 0) {
    return {
      ok: false,
      unreachable: {
        hostId,
        hostLabel: env.name,
        environmentId: env.id,
        environmentName: env.name,
        freshness: 'unverifiable',
        reason: 'budget_exhausted',
        durationMs: 0,
        message: 'Skipped paired server because total fan-out budget was exhausted.'
      }
    }
  }

  const hostBudgetMs = Math.min(perHostTimeoutMs, budgetRemaining)
  const hostDeadlineMs = startedAt + hostBudgetMs
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, hostBudgetMs)
  timer.unref?.()

  const buildFailure = (
    error: unknown
  ): { ok: false; unreachable: ProjectSessionsUnreachableHost } => ({
    ok: false,
    unreachable: {
      hostId,
      hostLabel: env.name,
      environmentId: env.id,
      environmentName: env.name,
      freshness: 'unverifiable',
      reason: classifyRemoteFailureReason(error, timedOut),
      durationMs: Math.max(0, Math.round(now() - startedAt)),
      message: errorMessageOf(error)
    }
  })

  try {
    const hostSignal = AbortSignal.any([signal, controller.signal])
    const nextCallOptions = (): RuntimeCallOptions => ({
      timeoutMs: Math.max(1, Math.floor(hostDeadlineMs - now())),
      deadlineMs: hostDeadlineMs,
      signal: hostSignal,
      skipUsageRecord: true
    })

    const client = createClient()
    // Discovery establishes contact once through the shared runtime transport before reading data.
    await client.call('status.get', undefined, nextCallOptions())
    if (hostSignal.aborted || now() >= hostDeadlineMs) {
      return buildFailure(
        new RuntimeClientError('runtime_timeout', 'Paired server probe timed out.')
      )
    }

    const callOptions = nextCallOptions()
    let firstCatalogError: unknown = null
    const failedMethods = new Set<string>()
    const wrappedCall = async (method: string): Promise<RuntimeRpcResponse<unknown>> => {
      const response = await wrapRpcCallAsResponse(client, callOptions)(method)
      if (!response.ok) {
        if (method === 'repo.list') {
          firstCatalogError = new RuntimeClientError(response.error.code, response.error.message)
        } else if (response.error.code !== 'method_not_found') {
          failedMethods.add(method)
        }
      }
      return response
    }

    const [catalog, psRes] = await Promise.all([
      fetchPairedServerCatalog(env.id, wrappedCall, null),
      client
        .call<RuntimeWorktreePsResult>('worktree.ps', { limit }, callOptions)
        .then((r) => ({ ok: true as const, value: r.result }))
        .catch((error) => ({ ok: false as const, error }))
    ])

    if (!catalog) {
      return buildFailure(
        firstCatalogError ?? new Error('Paired server repository catalog read failed.')
      )
    }
    if (!psRes.ok) {
      return buildFailure(psRes.error)
    }

    const psResult = psRes.value
    const snapshot: HostCatalogSnapshot = {
      endpointHostId: hostId,
      hostLabel: env.name,
      environmentId: env.id,
      environmentName: env.name,
      unsavedRemote: false,
      repos: catalog.repos,
      projects: [...catalog.projection.projects],
      setups: [...catalog.projection.setups],
      projectGroups: catalog.projectGroups,
      worktrees: psResult.worktrees ?? [],
      truncated: Boolean(psResult.truncated),
      durationMs: Math.max(0, Math.round(now() - startedAt))
    }
    const unreachable = incompleteProjectCatalog(snapshot, failedMethods)
    return { ok: true, snapshot, ...(unreachable ? { unreachable } : {}) }
  } catch (error) {
    return buildFailure(error)
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Filters disconnected SSH targets to only those associated with the matched project
 * (or targets with zero cached repos on the primary endpoint, where association cannot be ruled out).
 */
export function collectRelevantDisconnectedSshHosts(args: {
  sshTargets: readonly SshTargetSnapshot[]
  primaryRepos: readonly Repo[]
  matchedHostIds: ReadonlySet<string>
  foldedToHostId: ReadonlyMap<string, string>
  reachableHostIds: ReadonlySet<string>
}): ProjectSessionsUnreachableHost[] {
  const cachedRepoCountBySshHostId = new Map<string, number>()
  for (const repo of args.primaryRepos) {
    const hostId = getRepoExecutionHostId(repo)
    if (hostId.startsWith('ssh:')) {
      cachedRepoCountBySshHostId.set(hostId, (cachedRepoCountBySshHostId.get(hostId) ?? 0) + 1)
    }
  }

  const result: ProjectSessionsUnreachableHost[] = []
  for (const target of args.sshTargets) {
    if (target.connected === true) {
      continue
    }
    const sshHostId = toSshExecutionHostId(target.id)
    const foldedHostId = args.foldedToHostId.get(sshHostId)
    if (foldedHostId && args.reachableHostIds.has(foldedHostId)) {
      continue
    }
    const cachedCount = cachedRepoCountBySshHostId.get(sshHostId) ?? 0
    const associated = args.matchedHostIds.has(sshHostId) || cachedCount === 0
    if (!associated) {
      continue
    }
    result.push({
      hostId: sshHostId,
      hostLabel: target.name,
      environmentId: null,
      environmentName: null,
      freshness: 'unverifiable',
      reason: target.connected === false ? 'ssh_disconnected' : 'ssh_catalog_unavailable',
      message:
        target.connected === false
          ? `SSH target "${target.name}" is currently disconnected.`
          : `Could not verify the connection state of SSH target "${target.name}".`
    })
  }
  return result
}
