import type { AutomationLocalTrigger } from './automation-local-triggers'
import type { LocalSourceEvent } from './local-event-source-contract'

/** Whether a provider's event starts the rule. The owner's own events never do: the bot works as
 *  its owner there, so they would start it on its own work. */
export function matchesLocalTrigger(
  trigger: AutomationLocalTrigger,
  provider: string,
  event: LocalSourceEvent,
  /** The name of the bot whose rule this is, as it is addressed there. */
  botName?: string
): boolean {
  if (trigger.provider !== provider || trigger.kind !== event.kind || event.fromOwner) {
    return false
  }
  // An event that says whom it names is for those bots alone.
  const named = botName?.toLowerCase()
  if (event.mentions && !event.mentions.some((name) => name.toLowerCase() === named)) {
    return false
  }
  if (trigger.in?.length && !(event.place !== undefined && trigger.in.includes(event.place))) {
    return false
  }
  if (
    trigger.from?.length &&
    !(event.actorId !== undefined && trigger.from.includes(event.actorId))
  ) {
    return false
  }
  const needle = trigger.textContains?.toLowerCase()
  return !needle || (event.text ?? '').toLowerCase().includes(needle)
}
