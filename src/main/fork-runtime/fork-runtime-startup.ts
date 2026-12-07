import { registerProjectClientSessionRelay } from '../cross-host-project-sessions/project-client-session-startup'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { installSessionStatusBotWake } from '../session-status-bot-wake/session-status-bot-wake-install'

/** Fork features that start with every runtime; one call keeps the upstream constructor's seam to a line. */
export function startForkRuntimeFeatures(
  runtime: OrcaRuntimeService,
  transport: OrchestrationEnvironmentTransport | null
): void {
  registerProjectClientSessionRelay(runtime, transport)
  installSessionStatusBotWake(runtime)
}
