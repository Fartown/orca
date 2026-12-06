import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'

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
