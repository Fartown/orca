// One notice per stay: a session that stops is told to the bot only if it is still in that same
// stay, unread or followed by one of the bot's open items, once its delay ends. Pure; the watcher owns the timers these results ask for.
import type { AgentPhase, AgentTransition } from '../agent-status/lifecycle/agent-transitions'
import type { SessionStopKind } from './bot-wake-settings'

/** The stay a session stopped in: `stateStartedAt` is the status row's, so a new stay has a new one. */
export type SessionStop = { paneKey: string; kind: SessionStopKind; stateStartedAt: number }

export type SessionStopWatchState = {
  /** Stays waiting out their delay, by pane. */
  readonly pending: ReadonlyMap<string, SessionStop>
  /** Per pane, the `stateStartedAt` of the stay last told to the bot. */
  readonly notified: ReadonlyMap<string, number>
}

export const EMPTY_SESSION_STOP_WATCH: SessionStopWatchState = {
  pending: new Map(),
  notified: new Map()
}

/** The detector's pane change, as much of it as these rules read. */
export type ObservedPaneChange =
  | { kind: 'seeded'; paneKey: string }
  | { kind: 'observed'; paneKey: string; phase: AgentPhase }
  | { kind: 'moved'; paneKey: string; transition: AgentTransition | null; to?: AgentPhase }

/** The pane's status row when the change arrived; null without one. */
export type SessionStopRowFacts = {
  stateStartedAt: number
  excluded: boolean
  /** The conversation in the pane, when its host has named it; read to find the items following it. */
  orcaSessionId?: string | null
}

export type SessionStopChangeResult = {
  state: SessionStopWatchState
  /** Cancel this pane's timer. */
  disarm: boolean
  /** Start a single-shot timer for this stay. */
  arm: SessionStop | null
}

const NOTIFIED_PANES_MAX = 2000

export function sessionStopFence(stop: Pick<SessionStop, 'paneKey' | 'stateStartedAt'>): string {
  return `${stop.paneKey}:${stop.stateStartedAt}`
}

function stopKindOf(transition: AgentTransition | null): SessionStopKind | null {
  return transition === 'needs-input' || transition === 'turn-finished' || transition === 'errored'
    ? transition
    : null
}

function withPending(
  state: SessionStopWatchState,
  paneKey: string,
  stop: SessionStop | null
): SessionStopWatchState {
  const pending = new Map(state.pending)
  if (stop) {
    pending.set(paneKey, stop)
  } else {
    pending.delete(paneKey)
  }
  return { ...state, pending }
}

function armable(
  state: SessionStopWatchState,
  stop: SessionStop,
  row: SessionStopRowFacts,
  triggers: readonly SessionStopKind[]
): boolean {
  return (
    !row.excluded &&
    triggers.includes(stop.kind) &&
    state.notified.get(stop.paneKey) !== stop.stateStartedAt
  )
}

/** A restored or replayed row (`seeded`) neither starts nor ends a stay. */
export function applySessionPaneChange(
  state: SessionStopWatchState,
  change: ObservedPaneChange,
  row: SessionStopRowFacts | null,
  triggers: readonly SessionStopKind[]
): SessionStopChangeResult {
  const { paneKey } = change
  const waiting = state.pending.get(paneKey)
  if (change.kind === 'seeded') {
    return { state, disarm: false, arm: null }
  }
  if (change.kind === 'observed') {
    if (!waiting) {
      return { state, disarm: false, arm: null }
    }
    if (change.phase === 'working') {
      return { state: withPending(state, paneKey, null), disarm: true, arm: null }
    }
    // The same phase restated under a new start (blocked to waiting) is a new stay: its delay restarts.
    if (row && row.stateStartedAt !== waiting.stateStartedAt) {
      const restated = { ...waiting, stateStartedAt: row.stateStartedAt }
      const arm = armable(state, restated, row, triggers) ? restated : null
      return { state: withPending(state, paneKey, arm), disarm: true, arm }
    }
    return { state, disarm: false, arm: null }
  }
  const kind = stopKindOf(change.transition)
  const stop = kind && row ? { paneKey, kind, stateStartedAt: row.stateStartedAt } : null
  const arm = stop && row && armable(state, stop, row, triggers) ? stop : null
  return {
    state: waiting || arm ? withPending(state, paneKey, arm) : state,
    disarm: waiting !== undefined,
    arm
  }
}

/** The pane as it is when its delay ends; null when its status row is gone. */
export type SessionStopMaturityFacts = {
  stateStartedAt: number
  phase: AgentPhase
  /** The owner's read mark for the pane; absent when it was never read. */
  acknowledgedAt: number | undefined
  excluded: boolean
  /** An open item of the bot follows this session and is older than this stay: the bot is owed
   *  the stop even when the owner has read it. */
  followed?: boolean
}

function stillStopped(kind: SessionStopKind, phase: AgentPhase): boolean {
  return kind === 'needs-input' ? phase === 'needs-you' : phase === 'done'
}

export function isSessionStopRead(
  stop: Pick<SessionStop, 'stateStartedAt'>,
  current: Pick<SessionStopMaturityFacts, 'acknowledgedAt'>
): boolean {
  return current.acknowledgedAt !== undefined && current.acknowledgedAt >= stop.stateStartedAt
}

/** A stay the owner has read is told only once it has lasted this long unanswered. */
export const SEEN_STOP_DELAY_MS = 60 * 60_000

function sameStayStillStopped(stop: SessionStop, current: SessionStopMaturityFacts): boolean {
  return (
    !current.excluded &&
    current.stateStartedAt === stop.stateStartedAt &&
    stillStopped(stop.kind, current.phase)
  )
}

/** How long until a stay the owner has read is owed to the bot: 0 when due, null when it never is
 *  (a finished turn nobody follows asks nothing of the owner). */
function seenStopWaitMs(
  stop: SessionStop,
  current: SessionStopMaturityFacts,
  now: number
): number | null {
  if (current.followed !== true && stop.kind === 'turn-finished') {
    return null
  }
  return Math.max(0, stop.stateStartedAt + SEEN_STOP_DELAY_MS - now)
}

/** Whether a stay is still news for the bot: unread by the owner, or read but left unanswered for
 *  `SEEN_STOP_DELAY_MS`; `current` is null when the pane's row is gone or its host is out of
 *  contact, which is never taken as "still stopped". */
export function isSessionStopStillNews(
  stop: SessionStop,
  current: SessionStopMaturityFacts | null,
  now: number
): boolean {
  if (current === null || !sameStayStillStopped(stop, current)) {
    return false
  }
  return !isSessionStopRead(stop, current) || seenStopWaitMs(stop, current, now) === 0
}

/** The stay to tell the bot about, or null when it ended or is not the owner's news. `againInMs`
 *  asks for another look at a stay the owner has read but may still leave unanswered. */
export function matureSessionStop(
  state: SessionStopWatchState,
  stop: SessionStop,
  current: SessionStopMaturityFacts | null,
  now: number
): { state: SessionStopWatchState; notice: SessionStop | null; againInMs?: number } {
  const waiting = state.pending.get(stop.paneKey)
  if (!waiting || sessionStopFence(waiting) !== sessionStopFence(stop)) {
    return { state, notice: null }
  }
  const told = state.notified.get(stop.paneKey) === waiting.stateStartedAt
  if (
    !told &&
    current &&
    sameStayStillStopped(waiting, current) &&
    isSessionStopRead(waiting, current)
  ) {
    const wait = seenStopWaitMs(waiting, current, now)
    if (wait !== null && wait > 0) {
      return { state, notice: null, againInMs: wait }
    }
  }
  const cleared = withPending(state, stop.paneKey, null)
  if (!isSessionStopStillNews(waiting, current, now) || told) {
    return { state: cleared, notice: null }
  }
  const notified = new Map(cleared.notified)
  notified.delete(stop.paneKey)
  notified.set(stop.paneKey, waiting.stateStartedAt)
  if (notified.size > NOTIFIED_PANES_MAX) {
    const oldest = notified.keys().next().value
    if (oldest !== undefined) {
      notified.delete(oldest)
    }
  }
  return { state: { ...cleared, notified }, notice: waiting }
}
