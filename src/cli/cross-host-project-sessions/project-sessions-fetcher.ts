import { waitForPromiseWithSignal } from '../../shared/concurrency/abort-signal-reason'
import {
  getOrcadSshDeployment,
  type KnownRuntimeEnvironment
} from '../../shared/remote-runtime/host-catalog/runtime-environments'
import { listEnvironments } from '../../shared/remote-runtime/host-store/runtime-environment-store'
import type { SshConnectionState } from '../../shared/remote-runtime/ssh/ssh-types'
import type {
  HostCatalogSnapshot,
  PairedEnvironmentDescriptor,
  ProjectSessionsUnreachableHost,
  SshTargetSnapshot
} from '../../shared/cross-host-project-sessions/types'
import { fetchSshTargetSummaries } from '../hosts/host-selector-alternatives'
import { RuntimeClient } from '../runtime/client'
import {
  collectRelevantDisconnectedSshHosts,
  fetchSinglePairedServer
} from './project-sessions-paired-probe'
import {
  fetchPrimaryCatalogAndWorktrees,
  primaryCallOptions,
  type PrimaryProbe,
  type ProjectSessionsRpcClient
} from './project-sessions-primary-probe'

export { collectRelevantDisconnectedSshHosts, type ProjectSessionsRpcClient }

export const PRIMARY_ENDPOINT_TIMEOUT_MS = 10_000
export const PAIRED_FANOUT_CONCURRENCY = 4
export const PAIRED_PER_HOST_TIMEOUT_MS = 3_000
export const PAIRED_PER_HOST_FRESH_TIMEOUT_MS = 5_000
export const PAIRED_TOTAL_BUDGET_MS = 6_000
export const PAIRED_TOTAL_FRESH_BUDGET_MS = 8_000

export type FetchProjectSessionsInput = {
  client: ProjectSessionsRpcClient
  limit: number
  fresh: boolean
  now?: () => number
  listSavedEnvironments?: (userDataPath: string) => Promise<KnownRuntimeEnvironment[]>
  createPairedClient?: (
    userDataPath: string,
    perHostTimeoutMs: number,
    environmentId: string
  ) => ProjectSessionsRpcClient
  primaryTimeoutMs?: number
  perHostTimeoutMs?: number
  pairedTotalBudgetMs?: number
  concurrency?: number
}

export type FetchedProjectSessionsData = {
  snapshots: HostCatalogSnapshot[]
  sshTargets: SshTargetSnapshot[]
  pairedEnvironments: PairedEnvironmentDescriptor[]
  unreachableHosts: ProjectSessionsUnreachableHost[]
  fetchedAt: number
  primaryDeadlineMs: number
}

type RawSshTargetSummary = {
  id: string
  label?: string
  name?: string
  host?: string
  connected?: boolean
  connectionStatus?: string
  remotePlatform?: string | null
  managedServer?: boolean
}

async function fetchPrimarySshTargets(args: PrimaryProbe): Promise<SshTargetSnapshot[] | null> {
  const { client, primaryDeadlineMs, signal, now } = args
  const ssh = await fetchSshTargetSummaries<RawSshTargetSummary>(client, primaryCallOptions(args))
    .then(({ targets }) => (Array.isArray(targets) ? targets : null))
    .catch(() => null)
  if (!ssh) {
    return null
  }
  const managedSshTargetIds = new Set<string>()
  if (!client.isRemote) {
    for (const env of await args.savedEnvironments) {
      const targetId = getOrcadSshDeployment(env)?.sshTargetId.trim()
      if (targetId) {
        managedSshTargetIds.add(targetId)
      }
    }
  }

  return await Promise.all(
    ssh.map(async (target): Promise<SshTargetSnapshot> => {
      const managedServer = Boolean(target.managedServer) || managedSshTargetIds.has(target.id)
      const connected =
        target.connected ??
        (target.connectionStatus === undefined ? null : target.connectionStatus === 'connected')
      const needsState =
        managedServer || connected === null || (connected && !target.remotePlatform)
      const state =
        needsState && now() < primaryDeadlineMs && !signal.aborted
          ? await client
              .call<{ state: SshConnectionState | null }>(
                'ssh.getState',
                { targetId: target.id },
                primaryCallOptions(args)
              )
              .then((response) => response.result.state)
              .catch(() => null)
          : null
      return {
        id: target.id,
        name: target.label?.trim() || target.name?.trim() || target.host?.trim() || target.id,
        connected: state?.status === undefined ? connected : state.status === 'connected',
        remotePlatform: state?.remotePlatform ?? target.remotePlatform ?? null,
        managedServer,
        state: state?.managedServer ? { managedServer: state.managedServer } : null
      }
    })
  )
}

/**
 * Fetches project catalogs and worktree session summaries from the primary runtime (under a shared
 * 10s absolute deadline) and, when `!client.isRemote`, performs a bounded 1-shot concurrent fan-out
 * across all paired servers stored under `client.userDataPath`.
 */
export async function fetchCrossHostProjectSessions(
  input: FetchProjectSessionsInput
): Promise<FetchedProjectSessionsData> {
  const now = input.now ?? Date.now
  const startedAt = now()
  const primaryTimeoutMs = input.primaryTimeoutMs ?? PRIMARY_ENDPOINT_TIMEOUT_MS
  const perHostTimeoutMs =
    input.perHostTimeoutMs ??
    (input.fresh ? PAIRED_PER_HOST_FRESH_TIMEOUT_MS : PAIRED_PER_HOST_TIMEOUT_MS)
  const pairedTotalBudgetMs =
    input.pairedTotalBudgetMs ??
    (input.fresh ? PAIRED_TOTAL_FRESH_BUDGET_MS : PAIRED_TOTAL_BUDGET_MS)
  const concurrency = Math.max(1, input.concurrency ?? PAIRED_FANOUT_CONCURRENCY)
  const listSaved = input.listSavedEnvironments ?? listEnvironments
  const createPaired =
    input.createPairedClient ??
    ((userDataPath, timeoutMs, envId) => new RuntimeClient(userDataPath, timeoutMs, null, envId))

  const primaryDeadlineMs = startedAt + primaryTimeoutMs
  const primaryController = new AbortController()
  const { signal } = primaryController
  const primaryTimer = setTimeout(() => {
    primaryController.abort()
  }, primaryTimeoutMs)
  primaryTimer.unref?.()

  const pairedDeadlineMs = startedAt + pairedTotalBudgetMs
  const pairedOutcomes: Awaited<ReturnType<typeof fetchSinglePairedServer>>[] = []
  const savedCatalog = waitForPromiseWithSignal(
    Promise.resolve().then(() => listSaved(input.client.userDataPath)),
    signal
  ).then(
    (environments) => ({ environments, failure: null }),
    () => ({
      environments: [],
      failure: {
        hostId: 'local:paired-environments',
        hostLabel: 'Paired environment catalog',
        environmentId: null,
        environmentName: null,
        freshness: 'unverifiable',
        reason: 'environment_store_unavailable',
        message: 'Could not read the paired environment catalog for this Orca profile.'
      } satisfies ProjectSessionsUnreachableHost
    })
  )
  const savedEnvironments = savedCatalog.then(({ environments }) => environments)
  const primaryProbe = { client: input.client, primaryDeadlineMs, signal, now, savedEnvironments }
  const sshTargets = fetchPrimarySshTargets(primaryProbe)

  const runPairedFanout = async (): Promise<void> => {
    if (input.client.isRemote) {
      return
    }
    const environments = await savedEnvironments
    const readyIndices: number[] = []
    const managedIndices = new Map<number, string>()
    for (const [index, env] of environments.entries()) {
      const sshTargetId = getOrcadSshDeployment(env)?.sshTargetId.trim()
      if (sshTargetId) {
        managedIndices.set(index, sshTargetId)
      } else {
        readyIndices.push(index)
      }
    }

    // Keep independent pairings moving while the desktop confirms its managed SSH routes.
    const enqueueManaged = managedIndices.size
      ? sshTargets.then((targets) => {
          const unavailableTargets = new Set(
            targets?.filter((target) => target.connected !== true).map((target) => target.id)
          )
          for (const [index, sshTargetId] of managedIndices) {
            if (!unavailableTargets.has(sshTargetId)) {
              readyIndices.push(index)
            }
          }
        })
      : undefined
    let nextIndex = 0
    const worker = async (): Promise<void> => {
      while (!signal.aborted) {
        if (nextIndex >= readyIndices.length && enqueueManaged) {
          await enqueueManaged
        }
        const index = readyIndices[nextIndex]
        if (index === undefined || signal.aborted) {
          return
        }
        nextIndex += 1
        const env = environments[index]!
        pairedOutcomes[index] = await fetchSinglePairedServer({
          env,
          createClient: () => createPaired(input.client.userDataPath, perHostTimeoutMs, env.id),
          limit: input.limit,
          perHostTimeoutMs,
          pairedDeadlineMs,
          signal,
          now
        })
      }
    }

    const workerCount = Math.min(concurrency, environments.length)
    await Promise.all(Array.from({ length: workerCount }, () => worker()))
  }

  try {
    const [primaryResult] = await Promise.all([
      fetchPrimaryCatalogAndWorktrees({
        ...primaryProbe,
        limit: input.limit,
        sshTargets
      }).catch((error) => {
        primaryController.abort()
        throw error
      }),
      runPairedFanout()
    ])

    const { environments, failure: savedCatalogFailure } = await savedCatalog
    const pairedEnvironments: PairedEnvironmentDescriptor[] = environments.map((env) => {
      const deployment = input.client.isRemote ? undefined : getOrcadSshDeployment(env)
      return {
        id: env.id,
        name: env.name,
        ...(deployment
          ? { orcadDeployment: { kind: 'ssh' as const, sshTargetId: deployment.sshTargetId } }
          : {})
      }
    })

    return {
      snapshots: [
        primaryResult.snapshot,
        ...pairedOutcomes.flatMap((outcome) => (outcome.ok ? [outcome.snapshot] : []))
      ],
      sshTargets: primaryResult.sshTargets,
      pairedEnvironments,
      unreachableHosts: [
        ...(savedCatalogFailure ? [savedCatalogFailure] : []),
        ...primaryResult.unreachableHosts,
        ...pairedOutcomes.flatMap(({ unreachable }) => (unreachable ? [unreachable] : []))
      ],
      fetchedAt: now(),
      primaryDeadlineMs
    }
  } finally {
    clearTimeout(primaryTimer)
    primaryController.abort()
  }
}
