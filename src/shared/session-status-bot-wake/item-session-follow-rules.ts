// An open item that names a session (`orca_session_id:<id>` anywhere in what its bot or owner
// wrote) follows that session: the bot is owed the session's state whenever that state is newer
// than the item. Pure; Orca's own lines on the item are what make each state told once.
import { isOrcaSessionId } from '../agent-session/identity/orca-session-address'
import { ORCA_SESSION_ADDRESS_PREFIX } from '../agent-session/identity/orca-session-address-prefix'
import type { BotItemStatus } from '../bots/items/bot-items'

/** Orca's line on an item whose session went back to work. */
export const SESSION_RESUMED_WHY = 'session-resumed'
/** Orca's line on an item whose session stopped. */
export const SESSION_STOPPED_WHY = 'session-stopped'

export const FOLLOWED_SESSIONS_PER_ITEM_MAX = 20

export type FollowingItem = {
  uid: string
  number: number
  status: BotItemStatus
  /** When its bot or owner last wrote on it. */
  knownAt: number
  /** Orca's last "back to work" line on it; 0 without one. */
  resumedToldAt: number
  /** Orca's last "stopped" line on it; 0 without one. */
  stoppedToldAt: number
}

/** One event of an item, as much as following reads. */
export type FollowedItemEvent = {
  actor: { kind: string; why?: string }
  data: unknown
  createdAt: number
}

const SESSION_ID = new RegExp(`${ORCA_SESSION_ADDRESS_PREFIX}([A-Za-z0-9_-]+)`, 'g')

/** Every session id written as `orca_session_id:<id>` in the text, in order, without repeats. */
export function sessionIdsInText(text: string): string[] {
  const ids = new Set<string>()
  for (const match of text.matchAll(SESSION_ID)) {
    const id = match[1]
    if (id && isOrcaSessionId(id)) {
      ids.add(id)
    }
  }
  return [...ids]
}

/** What an item follows and what it already knows, from its events in any order. Orca's own lines
 *  name no session and never count as the item knowing more. */
export function readFollowedItem(
  item: { uid: string; number: number; status: BotItemStatus; createdAt: number },
  events: readonly FollowedItemEvent[]
): { item: FollowingItem; sessionIds: string[] } {
  const ids = new Set<string>()
  let knownAt = item.createdAt
  let resumedToldAt = 0
  let stoppedToldAt = 0
  for (const event of events) {
    if (event.actor.kind === 'orca') {
      if (event.actor.why === SESSION_RESUMED_WHY) {
        resumedToldAt = Math.max(resumedToldAt, event.createdAt)
      } else if (event.actor.why === SESSION_STOPPED_WHY) {
        stoppedToldAt = Math.max(stoppedToldAt, event.createdAt)
      }
      continue
    }
    knownAt = Math.max(knownAt, event.createdAt)
    for (const id of sessionIdsInText(JSON.stringify(event.data) ?? '')) {
      ids.add(id)
    }
  }
  return {
    item: {
      uid: item.uid,
      number: item.number,
      status: item.status,
      knownAt,
      resumedToldAt,
      stoppedToldAt
    },
    // The newest mentions win when an item names more sessions than it can follow.
    sessionIds: [...ids].slice(-FOLLOWED_SESSIONS_PER_ITEM_MAX)
  }
}

/** An item that says someone is still awaited, as opposed to one that says work is under way. */
function saysAwaited(status: BotItemStatus): boolean {
  return status === 'needs_you' || status === 'waiting' || status === 'planned'
}

/** The items owed "its session went back to work": they still say awaited, were last written
 *  before the session resumed, and were told no resume since. One line per update of the item, so
 *  a session its owner keeps talking to does not wake the bot each turn. */
export function itemsOwedResume(
  items: readonly FollowingItem[],
  resumedAt: number
): FollowingItem[] {
  return items.filter(
    (item) =>
      saysAwaited(item.status) && item.knownAt < resumedAt && item.resumedToldAt <= item.knownAt
  )
}

/** The items owed "its session stopped": written before this stay began and told no stop since it
 *  began, whatever their status and whether or not the owner has read the session. */
export function itemsOwedStop(
  items: readonly FollowingItem[],
  stateStartedAt: number
): FollowingItem[] {
  return items.filter(
    (item) => item.knownAt < stateStartedAt && item.stoppedToldAt < stateStartedAt
  )
}
