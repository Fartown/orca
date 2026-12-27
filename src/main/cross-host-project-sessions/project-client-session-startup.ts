import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import type { DeviceRegistry } from '../runtime/rpc/server/pairing/device-registry'
import { forgetProjectSessionDevice } from './project-session-listener-registry'

export function registerProjectClientSessionRelay(
  runtime: OrcaRuntimeService,
  transport: OrchestrationEnvironmentTransport | null
): void {
  if (!transport) {
    return
  }
  try {
    runtime.requireStore()
  } catch {
    return
  }
  void import('./project-client-session-relay').then(({ startProjectClientSessionRelay }) =>
    startProjectClientSessionRelay(runtime, transport)
  )
}

export function recoverProjectMailForPairedDevices(
  runtime: OrcaRuntimeService,
  registry: DeviceRegistry | null
): void {
  if (registry) {
    void import('./project-client-device-mail').then(({ settleProjectClientDeviceMail }) => {
      // The server has just read the file; a forced re-read here would land in a phone's reconnect.
      const known = new Set(registry.listDevices().map(({ deviceId }) => deviceId))
      settleProjectClientDeviceMail(runtime, (deviceId) => !known.has(deviceId))
    })
  }
}

/** A paired computer was removed: its listeners go now, and mail it still owes is settled. */
export function forgetRemovedProjectDevice(runtime: OrcaRuntimeService, deviceId: string): void {
  forgetProjectSessionDevice(runtime, deviceId)
  void import('./project-client-device-mail').then(({ settleProjectClientDeviceMail }) =>
    settleProjectClientDeviceMail(runtime, (id) => id === deviceId)
  )
}
