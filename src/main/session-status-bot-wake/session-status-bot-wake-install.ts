import type { OrcaRuntimeService } from '../runtime/orca-runtime'

/** Loads this runtime's saved choice; the watch itself starts only when it is on and names a bot. */
export function installSessionStatusBotWake(runtime: OrcaRuntimeService): void {
  try {
    runtime.requireStore()
  } catch {
    return
  }
  void import('./bot-wake-controller')
    .then(({ botWakeControllerFor }) => botWakeControllerFor(runtime)?.view())
    .catch((error: unknown) =>
      console.warn('[session-status-bot-wake] the saved settings were not loaded', error)
    )
}
