// The bot's open items that follow a session, read from its items store. Read only when a session
// changes state; each item's events are read again only after the item itself changed.
import { BOT_ITEM_OPEN_STATUSES } from '../../shared/bots/items/bot-items'
import {
  readFollowedItem,
  type FollowingItem
} from '../../shared/session-status-bot-wake/item-session-follow-rules'
import type { BotItemsRemote } from '../bots/items/bot-items-ops'

export const FOLLOWERS_FRESH_MS = 15_000
export const FOLLOWING_ITEMS_MAX = 200
const ITEM_EVENTS_MAX = 300

export type ItemSessionFollowersDeps = {
  now: () => number
  /** Null while the profile has no items file: nothing follows anything then. */
  store: () => Promise<Pick<BotItemsRemote, 'list' | 'eventsBefore' | 'orcaComment'> | null>
  /** Open item views re-read on change, as for any other item write. */
  changed: (items: readonly { uid: string; ownerBotId: string }[]) => void
}

export type ItemSessionFollowers = {
  /** The open items following this session; none for a session without an id. */
  of: (orcaSessionId: string | null | undefined) => Promise<readonly FollowingItem[]>
  /** Writes Orca's line on each item; a failed write is logged and loses only that line. */
  note: (items: readonly FollowingItem[], why: string, text: string) => Promise<void>
}

type ReadItem = { lastEventId: number; item: FollowingItem; sessionIds: string[] }

export function createItemSessionFollowers(
  botId: string,
  deps: ItemSessionFollowersDeps
): ItemSessionFollowers {
  const read = new Map<string, ReadItem>()
  let bySession = new Map<string, FollowingItem[]>()
  let loadedAt: number | null = null
  let loading: Promise<void> | null = null

  const load = async (): Promise<void> => {
    const store = await deps.store()
    const next = new Map<string, FollowingItem[]>()
    const seen = new Set<string>()
    if (store) {
      const { items } = await store.list({
        botId,
        statuses: BOT_ITEM_OPEN_STATUSES,
        skipCounts: true,
        limit: FOLLOWING_ITEMS_MAX
      })
      for (const record of items) {
        seen.add(record.uid)
        let known = read.get(record.uid)
        if (!known || known.lastEventId !== record.lastEventId) {
          const events = await store.eventsBefore(record.uid, 0, ITEM_EVENTS_MAX)
          known = { lastEventId: record.lastEventId, ...readFollowedItem(record, events) }
          read.set(record.uid, known)
        } else if (known.item.status !== record.status) {
          known = { ...known, item: { ...known.item, status: record.status } }
          read.set(record.uid, known)
        }
        for (const id of known.sessionIds) {
          next.set(id, [...(next.get(id) ?? []), known.item])
        }
      }
    }
    for (const uid of read.keys()) {
      if (!seen.has(uid)) {
        read.delete(uid)
      }
    }
    bySession = next
    loadedAt = deps.now()
  }

  const fresh = async (): Promise<void> => {
    if (loadedAt !== null && deps.now() - loadedAt < FOLLOWERS_FRESH_MS) {
      return
    }
    loading ??= load().finally(() => {
      loading = null
    })
    await loading
  }

  return {
    of: async (orcaSessionId) => {
      if (!orcaSessionId) {
        return []
      }
      await fresh()
      return bySession.get(orcaSessionId) ?? []
    },
    note: async (items, why, text) => {
      if (items.length === 0) {
        return
      }
      const store = await deps.store()
      if (!store) {
        return
      }
      for (const item of items) {
        try {
          await store.orcaComment(item.uid, text, why)
          deps.changed([{ uid: item.uid, ownerBotId: botId }])
        } catch (error) {
          console.warn('[session-status-bot-wake] an item could not be noted', error)
        }
      }
      // The lines just written are what keep the same state from being told twice.
      loadedAt = null
    }
  }
}
