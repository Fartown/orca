// Follows the host's agent transitions and reports each stay that outlasts its delay unread.
// The execution host pushes status rows here (SSH rows through the relay), so nothing is polled
// or read from a host: a host out of contact simply produces no change.
import type { AgentPaneChange } from '../agent-hooks/observations/agent-transition-detector'
import type { AgentStatusIpcPayload } from '../../shared/agent-status/contracts/agent-status-ipc-payload'
import type { AgentPhase } from '../../shared/agent-status/lifecycle/agent-transitions'
import {
  sessionStopDelayMs,
  type SessionStatusBotWakeSettings
} from '../../shared/session-status-bot-wake/bot-wake-settings'
import {
  applySessionPaneChange,
  EMPTY_SESSION_STOP_WATCH,
  matureSessionStop,
  type SessionStop
} from '../../shared/session-status-bot-wake/session-stop-notice-rules'
import type { SessionStopPlace } from './session-stop-exclusions'

export type SessionStopWatchDeps = {
  subscribe: (listener: (change: AgentPaneChange) => void) => () => void
  readRow: (paneKey: string) => AgentStatusIpcPayload | null
  phaseOf: (paneKey: string) => AgentPhase
  isExcluded: (paneKey: string, place: SessionStopPlace) => boolean
  acknowledgedAt: (paneKey: string) => number | undefined
  setTimer: (run: () => void, delayMs: number) => { cancel: () => void }
  settings: Pick<
    SessionStatusBotWakeSettings,
    'triggers' | 'attentionDelaySeconds' | 'finishedDelaySeconds'
  >
  matured: (stop: SessionStop, place: SessionStopPlace, row: AgentStatusIpcPayload) => void
}

/** Returns the stop function: it unsubscribes and cancels every timer. */
export function startSessionStopWatch(deps: SessionStopWatchDeps): () => void {
  let state = EMPTY_SESSION_STOP_WATCH
  const timers = new Map<string, { cancel: () => void }>()
  const places = new Map<string, SessionStopPlace>()

  const disarm = (paneKey: string): void => {
    timers.get(paneKey)?.cancel()
    timers.delete(paneKey)
  }

  const mature = (stop: SessionStop): void => {
    timers.delete(stop.paneKey)
    const place = places.get(stop.paneKey)
    places.delete(stop.paneKey)
    const row = deps.readRow(stop.paneKey)
    const result = matureSessionStop(
      state,
      stop,
      row && place
        ? {
            stateStartedAt: row.stateStartedAt,
            phase: deps.phaseOf(stop.paneKey),
            acknowledgedAt: deps.acknowledgedAt(stop.paneKey),
            excluded: deps.isExcluded(stop.paneKey, place)
          }
        : null
    )
    state = result.state
    if (result.notice && row && place) {
      deps.matured(result.notice, place, row)
    }
  }

  const unsubscribe = deps.subscribe((change) => {
    const { paneKey } = change
    // Most observations concern no waiting stay: read the row only when one could start or restart.
    const relevant =
      (change.kind === 'moved' && change.transition !== null) ||
      (change.kind === 'observed' && state.pending.has(paneKey))
    if (change.kind === 'moved') {
      places.set(paneKey, change.workspace)
    }
    const place = places.get(paneKey)
    const row = relevant && place ? deps.readRow(paneKey) : null
    const result = applySessionPaneChange(
      state,
      change,
      row && place
        ? { stateStartedAt: row.stateStartedAt, excluded: deps.isExcluded(paneKey, place) }
        : null,
      deps.settings.triggers
    )
    state = result.state
    if (result.disarm) {
      disarm(paneKey)
    }
    const { arm } = result
    if (arm) {
      timers.set(
        paneKey,
        deps.setTimer(() => mature(arm), sessionStopDelayMs(deps.settings, arm.kind))
      )
    } else if (!state.pending.has(paneKey)) {
      places.delete(paneKey)
    }
  })

  return () => {
    unsubscribe()
    for (const timer of timers.values()) {
      timer.cancel()
    }
    timers.clear()
    places.clear()
    state = EMPTY_SESSION_STOP_WATCH
  }
}
