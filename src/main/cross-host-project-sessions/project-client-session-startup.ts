import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import type { DeviceRegistry } from '../runtime/rpc/server/pairing/device-registry'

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
      const known = new Set(registry.listDevices({ fresh: true }).map(({ deviceId }) => deviceId))
      settleProjectClientDeviceMail(runtime, (deviceId) => !known.has(deviceId))
    })
  }
}
