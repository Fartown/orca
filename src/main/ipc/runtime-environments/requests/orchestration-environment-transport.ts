import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { getPreferredPairedRuntimeConnection } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  listEnvironments,
  resolveEnvironment
} from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { observeEnvironmentStoreReads } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-read-observation'
import { RuntimeEnvironmentStoreError } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-records'
import { environmentStoreWriteCount } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import { RemoteRuntimeClientError } from '../../../../shared/remote-runtime/remote-runtime-client-error'
import {
  orchestrationReadyTransportUnavailable,
  pairedOrchestrationPeers,
  type OrchestrationEnvironmentTransport,
  type ReadyOrchestrationEnvironmentTransport
} from '../../../runtime/orchestration/federation/environment-transport'
import { pairedRuntimeConnectionIdentity } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import {
  listSharedHostEnvironments,
  sharedHostEnvironmentNamed,
  sharedHostKey,
  sharedHostsReady
} from '../../../../shared/remote-runtime/pairing/shared-host-keys'
import { onRemoteRuntimeConnectionReady } from '../connections/runtime-environment-connection-ready'
import { runtimeEnvironmentConnectionPairingKey } from '../connections/runtime-environment-capability-evidence'
import { onRuntimeEnvironmentRemoved } from '../catalog/runtime-environment-removal-hooks'
import {
  runtimeEnvironmentChangedFailure,
  runtimeEnvironmentRevisionFailure
} from './runtime-environment-revision-guard'

async function acquireReadyOrchestrationEnvironment(
  userDataPath: string,
  selector: string,
  expectedPairingRevision?: number
) {
  const { captureReadyRemoteRuntimeSharedControl } =
    await import('../../../cross-host-project-sessions/shared-ready-control-lease')
  const environment = await resolveEnvironment(userDataPath, selector)
  const pairingRevision = environment.pairingRevision ?? environment.createdAt
  const failure = runtimeEnvironmentRevisionFailure(environment, expectedPairingRevision, '')
  if (failure?.ok === false) {
    return failure
  }
  const connection = getPreferredPairedRuntimeConnection(environment)
  const pairingKey = runtimeEnvironmentConnectionPairingKey(connection)
  const lease = captureReadyRemoteRuntimeSharedControl(environment.id, pairingKey)
  if (!lease) {
    return orchestrationReadyTransportUnavailable()
  }
  let runtimeId: string | undefined
  const assertReady = (): void => {
    if (!lease.isCurrent()) {
      const { code, message } = orchestrationReadyTransportUnavailable().error
      throw new RemoteRuntimeClientError(code, message)
    }
  }
  const request: ReadyOrchestrationEnvironmentTransport['call'] = async (
    method,
    params,
    timeoutMs = 15_000,
    envelope,
    send
  ) => {
    try {
      return await lease.connection.request(method, params, timeoutMs, envelope, send?.signal, {
        readyGuard: assertReady,
        idlePassive: true,
        prepareRequest: send?.prepareRequest,
        prepareGuard: async (connection) => {
          const commit = await send?.prepareGuard?.(connection)
          const observed = await observeEnvironmentStoreReads(
            () => resolveEnvironment(userDataPath, environment.id),
            environmentStoreWriteCount
          ).catch((error: unknown) => {
            if (
              error instanceof RuntimeEnvironmentStoreError &&
              error.code === 'invalid_argument'
            ) {
              throw new RemoteRuntimeClientError('runtime_environment_changed', error.message)
            }
            throw error
          })
          return () => {
            if (!observed.current || observed.generation !== environmentStoreWriteCount()) {
              return false
            }
            const latest = observed.value
            if (
              latest.id !== environment.id ||
              (latest.pairingRevision ?? latest.createdAt) !== pairingRevision ||
              runtimeEnvironmentConnectionPairingKey(
                getPreferredPairedRuntimeConnection(latest)
              ) !== pairingKey
            ) {
              throw new RemoteRuntimeClientError(
                'runtime_environment_changed',
                'Runtime environment pairing changed; refresh and try again'
              )
            }
            return commit?.() !== false && observed.generation === environmentStoreWriteCount()
          }
        }
      })
    } catch (error) {
      if (send?.signal?.aborted) {
        throw error
      }
      if (!lease.isCurrent()) {
        return orchestrationReadyTransportUnavailable(method)
      }
      if (
        error instanceof RemoteRuntimeClientError &&
        error.code === 'runtime_environment_changed'
      ) {
        return { id: method, ok: false, error: { code: error.code, message: error.message } }
      }
      throw error
    }
  }

  const transport: ReadyOrchestrationEnvironmentTransport = {
    isCurrent: lease.isCurrent,
    call: async (method, params, timeoutMs, envelope, send) => {
      if (method === 'status.get' || runtimeId === undefined) {
        const status =
          method === 'status.get'
            ? await request(method, params, timeoutMs, envelope, send)
            : await request('status.get', { probe: true }, timeoutMs, undefined, {
                signal: send?.signal
              })
        if (!status.ok) {
          return status
        }
        if (!lease.isCurrent()) {
          return orchestrationReadyTransportUnavailable(method)
        }
        const reportedRuntimeId = status._meta.runtimeId
        if (
          (runtimeId !== undefined && runtimeId !== reportedRuntimeId) ||
          (send?.expectedRuntimeId !== undefined && send.expectedRuntimeId !== reportedRuntimeId)
        ) {
          return runtimeEnvironmentChangedFailure({ runtimeId: reportedRuntimeId }, method)
        }
        runtimeId = reportedRuntimeId
        if (method === 'status.get') {
          return status
        }
      }
      if (send?.expectedRuntimeId !== undefined && send.expectedRuntimeId !== runtimeId) {
        return runtimeEnvironmentChangedFailure({ runtimeId: runtimeId ?? null }, method)
      }
      return request(method, params, timeoutMs, envelope, send)
    }
  }
  return transport
}

/** Dials this host's paired servers for cross-server orchestration, and the hosts of agents shared
 *  with this computer, which take mail as paired servers do; host-free, so desktop and orcad share it. */
export function createOrchestrationEnvironmentTransport(): OrchestrationEnvironmentTransport {
  // Read per call: the desktop settles userData casing only after app.setName.
  const registryRoot = (): string => getAppEnvironment().getPath('userData')
  // Every read waits for the kept shares to load, so a restart never reads a share as removed.
  const servers = async () => {
    await sharedHostsReady()
    return [...(await listEnvironments(registryRoot())), ...listSharedHostEnvironments()]
  }
  const acquireReady: NonNullable<OrchestrationEnvironmentTransport['acquireReady']> = (
    selector,
    expectedPairingRevision
  ) => acquireReadyOrchestrationEnvironment(registryRoot(), selector, expectedPairingRevision)
  return {
    acquireReady,
    onEnvironmentReady: onRemoteRuntimeConnectionReady,
    resolve: async (selector) => {
      await sharedHostsReady()
      // A shared host by id first, then a paired server by id or name, then a shared host by name.
      const environment = await resolveEnvironment(registryRoot(), selector).catch(
        (error: unknown) => sharedHostEnvironmentNamed(selector) ?? Promise.reject(error)
      )
      const connection = getPreferredPairedRuntimeConnection(environment)
      const share = sharedHostKey(environment.id) !== null
      return {
        environmentId: environment.id,
        name: environment.name,
        ...(share ? { sharedHost: true as const } : {}),
        ...pairedOrchestrationPeers(
          connection.hostPublicKeyB64,
          pairedRuntimeConnectionIdentity(connection),
          { share }
        ),
        pairingRevision: environment.pairingRevision ?? environment.createdAt
      }
    },
    list: async () =>
      (await servers()).map((environment) => ({
        environmentId: environment.id,
        name: environment.name
      })),
    hasEnvironment: async (environmentId) =>
      (await servers()).some((environment) => environment.id === environmentId),
    onEnvironmentRemoved: onRuntimeEnvironmentRemoved,
    // Loaded on first dial: the routing graph is large and most hosts never place remote workers.
    call: async (selector, method, params, timeoutMs, envelope, expectedPairingRevision, send) => {
      if (send?.sharedReadyOnly) {
        const ready = await acquireReady(selector, expectedPairingRevision)
        return 'call' in ready ? ready.call(method, params, timeoutMs, envelope, send) : ready
      }
      if (send?.readyOnly) {
        const environment = await resolveEnvironment(registryRoot(), selector)
        const connection = getPreferredPairedRuntimeConnection(environment)
        const { isRemoteRuntimeConnectionReady } =
          await import('../connections/runtime-environment-request-connections')
        if (!isRemoteRuntimeConnectionReady(environment.id, connection)) {
          return orchestrationReadyTransportUnavailable()
        }
      }
      return (await import('./runtime-environment-transport-routing')).callRuntimeEnvironment(
        registryRoot(),
        selector,
        method,
        params,
        timeoutMs,
        expectedPairingRevision,
        envelope,
        send && {
          ...(send.prepareRequest ? { prepareRequest: send.prepareRequest } : {}),
          ...(send.prepareGuard ? { prepareGuard: send.prepareGuard } : {}),
          ...(send.expectedRuntimeId === undefined
            ? {}
            : { expectedEnvironmentRuntimeId: send.expectedRuntimeId }),
          ...(send.observeOnly ? { observeOnly: true } : {}),
          ...(send.signal ? { signal: send.signal } : {}),
          ...(send.readyOnly
            ? { background: true, preparation: { wslStart: 'never' as const, background: true } }
            : {})
        }
      )
    }
  }
}
