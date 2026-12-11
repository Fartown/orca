// Providers are plugins, and only a desktop Orca runs plugins: a headless runtime (an SSH host's
// orcad) would save a local rule that never fires.
import { isLocalTrigger } from '../../shared/local-event-sources/automation-local-triggers'

let pluginsRunHere = false

export function markLocalEventSourcePlugins(run: boolean): void {
  pluginsRunHere = run
}

export function localEventSourcesRefusal(
  on: readonly { source: string }[] | undefined
): string | null {
  return !pluginsRunHere && (on ?? []).some(isLocalTrigger)
    ? "This Orca runs no plugins, so local event sources can't start its bots' runs. Make the rule on a bot that runs in the desktop Orca."
    : null
}
