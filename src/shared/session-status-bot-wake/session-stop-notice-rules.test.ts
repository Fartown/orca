import { describe, expect, it } from 'vitest'
import { SESSION_STOP_KINDS } from './bot-wake-settings'
import {
  applySessionPaneChange,
  EMPTY_SESSION_STOP_WATCH,
  matureSessionStop,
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
