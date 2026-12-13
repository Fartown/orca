// Times each stay a source reports and, when its delay ends, asks that source what the session is
// now. A source that cannot answer (row gone, host out of contact) ends the stay without a notice:
// an old state is never sent.
import {
  sessionStopDelayMs,
  type SessionStatusBotWakeSettings
} from '../../shared/session-status-bot-wake/bot-wake-settings'
import {
  applySessionPaneChange,
  EMPTY_SESSION_STOP_WATCH,
  matureSessionStop,
  type ObservedPaneChange,
  type SessionStop,
  type SessionStopMaturityFacts,
  type SessionStopRowFacts
} from '../../shared/session-status-bot-wake/session-stop-notice-rules'

/** A session as its host reports it now, with the notice that would name it. */
export type SessionStopReading<Notice> = { facts: SessionStopMaturityFacts; notice: Notice }

/** A session as a source first sees it after a start or regained contact: no move was observed. */
export type SessionBaseline = {
  paneKey: string
  phase: 'working' | 'done' | 'needs-you'
  row: SessionStopRowFacts
}

/** What a source reports into. */
export type SessionStopSourceSink = {
  observe: (change: ObservedPaneChange, row: SessionStopRowFacts | null) => void
  pendingKeys: (accept: (paneKey: string) => boolean) => string[]
  baseline: (session: SessionBaseline) => void
}

export type SessionStopWatchDeps<Notice> = {
  setTimer: (run: () => void, delayMs: number) => { cancel: () => void }
  /** Read per change, so saved timing and triggers apply without restarting the watch. */
  settings: () => Pick<
    SessionStatusBotWakeSettings,
    'triggers' | 'attentionDelaySeconds' | 'finishedDelaySeconds'
  >
  /** Null when the session's row is gone or its host cannot be read now. */
  read: (stop: SessionStop) => Promise<SessionStopReading<Notice> | null>
  matured: (notice: Notice) => void
}

export type SessionStopWatch = {
  observe: (change: ObservedPaneChange, row: SessionStopRowFacts | null) => void
  /** The stays waiting out their delay under keys this predicate accepts. */
  pendingKeys: (accept: (paneKey: string) => boolean) => string[]
  stop: () => void
}

export function createSessionStopWatch<Notice>(
  deps: SessionStopWatchDeps<Notice>
): SessionStopWatch {
  let state = EMPTY_SESSION_STOP_WATCH
  let stopped = false
  const timers = new Map<string, { cancel: () => void }>()

  const disarm = (paneKey: string): void => {
    timers.get(paneKey)?.cancel()
    timers.delete(paneKey)
  }

  const mature = async (stop: SessionStop): Promise<void> => {
    timers.delete(stop.paneKey)
    const reading = deps.settings().triggers.includes(stop.kind) ? await deps.read(stop) : null
    if (stopped) {
      return
    }
    const result = matureSessionStop(state, stop, reading?.facts ?? null)
    state = result.state
    if (result.notice && reading) {
      deps.matured(reading.notice)
    }
  }

  return {
    observe: (change, row) => {
      if (stopped) {
        return
      }
      const settings = deps.settings()
      const result = applySessionPaneChange(state, change, row, settings.triggers)
      state = result.state
      if (result.disarm) {
        disarm(change.paneKey)
      }
      const { arm } = result
      if (arm) {
        timers.set(
          change.paneKey,
          deps.setTimer(
            () => {
              // A failed read ends this stay unsent; the timer must never throw into the event loop.
              mature(arm).catch((error: unknown) => {
                state = matureSessionStop(state, arm, null).state
                console.warn('[session-status-bot-wake] a stopped session could not be read', error)
              })
            },
            sessionStopDelayMs(settings, arm.kind)
          )
        )
      }
    },
    pendingKeys: (accept) => [...state.pending.keys()].filter(accept),
    stop: () => {
      stopped = true
      for (const timer of timers.values()) {
        timer.cancel()
      }
      timers.clear()
      state = EMPTY_SESSION_STOP_WATCH
    }
  }
}
