import { describe, expect, it } from 'vitest'
import { SESSION_STOP_KINDS } from './bot-wake-settings'
import {
  applySessionPaneChange,
  EMPTY_SESSION_STOP_WATCH,
  matureSessionStop as matureSessionStopAt,
  SEEN_STOP_DELAY_MS,
  type SessionStopMaturityFacts,
  type ObservedPaneChange,
  type SessionStop,
  type SessionStopWatchState
} from './session-stop-notice-rules'

const PANE = 'tab-1:leaf-1'
const STARTED = 1_000
const UNREAD_DONE = {
  stateStartedAt: STARTED,
  phase: 'done' as const,
  acknowledgedAt: undefined,
  excluded: false
}

// Moments after the stop, unless a case says how long it has lasted.
function matureSessionStop(
  state: SessionStopWatchState,
  stop: SessionStop,
  current: SessionStopMaturityFacts | null,
  now = STARTED + 1
) {
  return matureSessionStopAt(state, stop, current, now)
}

function stopped(
  state: SessionStopWatchState = EMPTY_SESSION_STOP_WATCH,
  stateStartedAt = STARTED
) {
  return applySessionPaneChange(
    state,
    { kind: 'moved', paneKey: PANE, transition: 'turn-finished' },
    { stateStartedAt, excluded: false },
    SESSION_STOP_KINDS
  )
}

function armed(): { state: SessionStopWatchState; stop: SessionStop } {
  const result = stopped()
  if (!result.arm) {
    throw new Error('the stop did not arm')
  }
  return { state: result.state, stop: result.arm }
}

describe('session stop notice rules', () => {
  it('tells one stay at most once, however often the same stay is reported again', () => {
    const { state, stop } = armed()
    const first = matureSessionStop(state, stop, UNREAD_DONE)
    expect(first.notice).toEqual({ paneKey: PANE, kind: 'turn-finished', stateStartedAt: STARTED })

    // The timer firing twice, and the same row replayed as a fresh move, add nothing.
    expect(matureSessionStop(first.state, stop, UNREAD_DONE).notice).toBeNull()
    const replayed = stopped(first.state)
    expect(replayed.arm).toBeNull()
    expect(matureSessionStop(replayed.state, stop, UNREAD_DONE).notice).toBeNull()

    // A later stay of the same pane is its own news.
    const next = stopped(first.state, 2_000)
    expect(next.arm).toEqual({ paneKey: PANE, kind: 'turn-finished', stateStartedAt: 2_000 })
  })

  it.each<[string, ObservedPaneChange]>([
    ['a new prompt', { kind: 'moved', paneKey: PANE, transition: 'prompt-submitted' }],
    ['the pane going away', { kind: 'moved', paneKey: PANE, transition: null }],
    ['work observed again', { kind: 'observed', paneKey: PANE, phase: 'working' }]
  ])('sends nothing when the stay ended by %s before its delay did', (_name, leaving) => {
    const { state, stop } = armed()
    const left = applySessionPaneChange(state, leaving, null, SESSION_STOP_KINDS)
    expect(left.disarm).toBe(true)
    expect(left.arm).toBeNull()
    // Even a timer that still fires, with the row back in the same shape, finds nothing waiting.
    expect(matureSessionStop(left.state, stop, UNREAD_DONE).notice).toBeNull()
  })

  it('sends nothing for a stay the owner read, a row that moved on, or a pane no longer theirs', () => {
    const { state, stop } = armed()
    expect(
      matureSessionStop(state, stop, { ...UNREAD_DONE, acknowledgedAt: STARTED }).notice
    ).toBeNull()
    expect(
      matureSessionStop(state, stop, { ...UNREAD_DONE, acknowledgedAt: 5_000 }).notice
    ).toBeNull()
    expect(
      matureSessionStop(state, stop, { ...UNREAD_DONE, stateStartedAt: 2_000 }).notice
    ).toBeNull()
    expect(matureSessionStop(state, stop, { ...UNREAD_DONE, phase: 'working' }).notice).toBeNull()
    expect(matureSessionStop(state, stop, { ...UNREAD_DONE, excluded: true }).notice).toBeNull()
    expect(matureSessionStop(state, stop, null).notice).toBeNull()
    // A read mark older than the stay leaves it unread.
    expect(matureSessionStop(state, stop, { ...UNREAD_DONE, acknowledgedAt: 999 }).notice).toEqual(
      stop
    )
  })

  it('tells a stay the owner read only after an hour unanswered, and never a finished turn nobody follows', () => {
    const asked = applySessionPaneChange(
      EMPTY_SESSION_STOP_WATCH,
      { kind: 'moved', paneKey: PANE, transition: 'needs-input' },
      { stateStartedAt: STARTED, excluded: false },
      SESSION_STOP_KINDS
    )
    const stop = asked.arm
    if (!stop) {
      throw new Error('the stop did not arm')
    }
    const read = {
      stateStartedAt: STARTED,
      phase: 'needs-you' as const,
      acknowledgedAt: STARTED + 5,
      excluded: false
    }
    const early = matureSessionStop(asked.state, stop, read, STARTED + 180_000)
    expect(early.notice).toBeNull()
    expect(early.againInMs).toBe(SEEN_STOP_DELAY_MS - 180_000)
    // Still waiting: the later look tells it, and an answer meanwhile ends it untold.
    expect(matureSessionStop(early.state, stop, read, STARTED + SEEN_STOP_DELAY_MS).notice).toEqual(
      stop
    )
    expect(
      matureSessionStop(
        early.state,
        stop,
        { ...read, phase: 'working' },
        STARTED + SEEN_STOP_DELAY_MS
      ).notice
    ).toBeNull()

    const finished = armed()
    const readDone = { ...UNREAD_DONE, acknowledgedAt: STARTED + 5 }
    const unfollowed = matureSessionStop(finished.state, finished.stop, readDone, STARTED + 600_000)
    expect(unfollowed.againInMs).toBeUndefined()
    expect(unfollowed.state.pending.size).toBe(0)
    expect(
      matureSessionStop(
        finished.state,
        finished.stop,
        { ...readDone, followed: true },
        STARTED + 600_000
      ).againInMs
    ).toBe(SEEN_STOP_DELAY_MS - 600_000)
  })

  it('never starts a stay from a restored row, an excluded pane, or a trigger that is off', () => {
    const row = { stateStartedAt: STARTED, excluded: false }
    expect(
      applySessionPaneChange(
        EMPTY_SESSION_STOP_WATCH,
        { kind: 'seeded', paneKey: PANE },
        row,
        SESSION_STOP_KINDS
      ).arm
    ).toBeNull()
    const finished: ObservedPaneChange = {
      kind: 'moved',
      paneKey: PANE,
      transition: 'turn-finished'
    }
    expect(
      applySessionPaneChange(
        EMPTY_SESSION_STOP_WATCH,
        finished,
        { ...row, excluded: true },
        SESSION_STOP_KINDS
      ).arm
    ).toBeNull()
    expect(
      applySessionPaneChange(EMPTY_SESSION_STOP_WATCH, finished, row, ['needs-input']).arm
    ).toBeNull()
  })
})
