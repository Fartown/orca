import { describe, expect, it } from 'vitest'
import {
  itemsOwedResume,
  itemsOwedStop,
  readFollowedItem,
  SESSION_RESUMED_WHY,
  SESSION_STOPPED_WHY,
  type FollowedItemEvent,
  type FollowingItem
} from './item-session-follow-rules'
import { isSessionStopStillNews } from './session-stop-notice-rules'

const SESSION = '42719deb-71a1-4052-b4a4-4eaf24ac89d7'
const OTHER = '67b2311d-007b-4f4f-80aa-4840d19623bb'
const BOT = { kind: 'bot', botId: 'b', chatId: 'c' }

function item(over: Partial<FollowingItem> = {}): FollowingItem {
  return {
    uid: 'u',
    number: 86,
    status: 'needs_you',
    knownAt: 1_000,
    resumedToldAt: 0,
    stoppedToldAt: 0,
    ...over
  }
}

describe('an item following a session', () => {
  it('follows every session its bot or owner named, and knows what they last wrote', () => {
    const events: FollowedItemEvent[] = [
      {
        actor: BOT,
        data: { description: `[会话](orca_session_id:${SESSION}@2f2f5475) 在等你` },
        createdAt: 100
      },
      {
        actor: { kind: 'owner' },
        data: { text: `orca agent read orca_session_id:${OTHER} --environment dbox` },
        createdAt: 300
      },
      { actor: { kind: 'orca', why: SESSION_RESUMED_WHY }, data: { text: 'x' }, createdAt: 400 },
      { actor: { kind: 'orca', why: SESSION_STOPPED_WHY }, data: { text: 'y' }, createdAt: 500 },
      { actor: BOT, data: { text: 'orca_session_id:not a session' }, createdAt: 200 }
    ]
    const read = readFollowedItem(
      { uid: 'u', number: 86, status: 'needs_you', createdAt: 50 },
      events
    )
    expect(read.sessionIds).toEqual([SESSION, OTHER])
    // Orca's own lines never count as the item knowing more.
    expect(read.item).toMatchObject({ knownAt: 300, resumedToldAt: 400, stoppedToldAt: 500 })
  })

  it('is owed a resume once per update, only while it still says someone is awaited', () => {
    expect(itemsOwedResume([item()], 2_000)).toHaveLength(1)
    // Written after the session resumed: it already knows.
    expect(itemsOwedResume([item({ knownAt: 3_000 })], 2_000)).toHaveLength(0)
    // Told once; later turns of the same conversation wake no one until the item is rewritten.
    expect(itemsOwedResume([item({ resumedToldAt: 2_100 })], 5_000)).toHaveLength(0)
    expect(itemsOwedResume([item({ resumedToldAt: 2_100, knownAt: 3_000 })], 5_000)).toHaveLength(1)
    expect(itemsOwedResume([item({ status: 'working' })], 2_000)).toHaveLength(0)
    expect(itemsOwedResume([item({ status: 'planned' })], 2_000)).toHaveLength(1)
  })

  it('is owed each stop that began after it was written, once', () => {
    expect(itemsOwedStop([item({ status: 'working' })], 2_000)).toHaveLength(1)
    expect(itemsOwedStop([item({ knownAt: 2_500 })], 2_000)).toHaveLength(0)
    // The same stay seen again after a restart or regained contact is not told again.
    expect(itemsOwedStop([item({ stoppedToldAt: 2_600 })], 2_000)).toHaveLength(0)
    expect(itemsOwedStop([item({ stoppedToldAt: 2_600 })], 9_000)).toHaveLength(1)
  })

  it('keeps a stop the owner has read as news only when followed and left an hour', () => {
    const stop = { paneKey: 'p', kind: 'turn-finished' as const, stateStartedAt: 2_000 }
    const read = { stateStartedAt: 2_000, phase: 'done' as const, acknowledgedAt: 2_500 }
    const hourOn = 2_000 + 60 * 60_000
    expect(isSessionStopStillNews(stop, { ...read, excluded: false }, hourOn)).toBe(false)
    expect(isSessionStopStillNews(stop, { ...read, excluded: false, followed: true }, 3_000)).toBe(
      false
    )
    expect(isSessionStopStillNews(stop, { ...read, excluded: false, followed: true }, hourOn)).toBe(
      true
    )
    expect(isSessionStopStillNews(stop, { ...read, excluded: true, followed: true }, hourOn)).toBe(
      false
    )
  })
})
