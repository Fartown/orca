// Rules on a local event source: a provider on this machine reads the service and Orca matches its
// events here, so the rule and what it matches are never sent to Orca Cloud.
import { LOCAL_EVENT_SOURCE_ID_PATTERN, type LocalSourceEvent } from './local-event-source-contract'

const MAX_FILTER_LENGTH = 200
const MAX_LIST = 20

/** `local.<provider>.<kind>`: one kind of event from one provider. */
export type AutomationLocalTrigger = {
  id: string
  source: 'local'
  event: 'event'
  /** The provider that reads the service (LocalEventSourceDescription.id). */
  provider: string
  /** The provider's name for the event. */
  kind: string
  /** Places as the provider names them; absent listens wherever the provider reads. */
  in?: string[]
  /** Matched case-insensitively against the event's text. */
  textContains?: string
  /** Only these people's events, by the provider's id for them; absent means anyone. */
  from?: string[]
  /** Display names by the `in` or `from` value they name; never matched. */
  names?: Record<string, string>
}

export function isLocalTrigger<Rule extends { source: string }>(
  trigger: Rule
): trigger is Extract<Rule, { source: 'local' }> {
  return trigger.source === 'local'
}

export function assertLocalTrigger(trigger: AutomationLocalTrigger): void {
  if (
    !LOCAL_EVENT_SOURCE_ID_PATTERN.test(trigger.provider) ||
    !LOCAL_EVENT_SOURCE_ID_PATTERN.test(trigger.kind)
  ) {
    throw new Error('A local event names its provider and kind: local.<provider>.<kind>.')
  }
  const lists = [trigger.in ?? [], trigger.from ?? []]
  if (
    lists.some((list) => list.length > MAX_LIST) ||
    [...lists.flat(), trigger.textContains ?? ''].some((text) => text.length > MAX_FILTER_LENGTH)
  ) {
    throw new Error(`The local.${trigger.provider}.${trigger.kind} trigger's filters are too long.`)
  }
}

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
