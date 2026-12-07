import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import type { LocalTasksDatabase } from '../local-tasks-database'
import type { LocalTaskRecommendationPorts } from './local-task-recommendation-ports'
import type { LocalTaskRecommendationEndedReason } from './local-task-recommendation-rows'
import { closeLocalTaskRecommendationSession } from './local-task-recommendation-session-end'
import { readLocalTaskRecommendationRows } from './local-task-recommendation-store'

const LOG = '[local-tasks:recommend]'

type Deps = {
  db: LocalTasksDatabase
  ports: Pick<
    LocalTaskRecommendationPorts,
    'paneSession' | 'chatEnded' | 'sessionsRestored' | 'isOrchestrationWorker'
  >
  now: () => number
  watching: () => boolean
  queue: (work: () => void) => void
  /** A row closed: its session is over. */
  sessionEnded: () => void
}

/**
 * Closes the rows of this host's sessions that ended (Fartown/orca#203). Only on evidence: a pane
 * whose status the host took away, a chat a person closed. A pane the status table says nothing
 * about is closed once, after this process has its terminals back; a host that cannot tell when
 * that is leaves such rows open.
 */
export class LocalTaskRecommendationSessionEnds {
  constructor(private readonly deps: Deps) {}

  onPaneEnded(paneKey: string): void {
    this.deps.queue(() => {
      // Why re-read: the same pane may already hold a new agent session by the time this runs.
      if (this.deps.watching() && this.deps.ports.paneSession(paneKey) !== 'live') {
        this.close({ paneKey }, 'exited')
      }
    })
  }

  onChatRecords(sessionIds: readonly string[]): void {
    for (const sessionId of sessionIds) {
      if (this.deps.ports.chatEnded(sessionId) === true) {
        this.deps.queue(() => this.close({ sessionId }, 'exited'))
      }
    }
  }

  /** Rows left open by a run that ended before their sessions did. */
  reconcile(): void {
    this.deps.queue(() => this.closeEnded(false))
    void this.deps.ports.sessionsRestored
      ?.then(() => this.deps.queue(() => this.closeEnded(true)))
      .catch((error) => console.error(LOG, 'waiting for restored sessions failed', error))
  }

  private closeEnded(restored: boolean): void {
    if (!this.deps.watching() || this.deps.db.readOnly) {
      return
    }
    try {
      const open = readLocalTaskRecommendationRows(
        this.deps.db,
        'host_id = ? AND closed_at IS NULL',
        LOCAL_EXECUTION_HOST_ID
      )
      let closed = 0
      for (const row of open) {
        if (row.surface === 'chat') {
          closed +=
            row.sessionId && this.deps.ports.chatEnded(row.sessionId) === true
              ? Number(this.close({ sessionId: row.sessionId }, 'reconciled'))
              : 0
          continue
        }
        const seen = row.paneKey ? this.deps.ports.paneSession(row.paneKey) : 'unknown'
        if (seen === 'exited' || (seen === 'unknown' && restored)) {
          closed += Number(this.close({ paneKey: row.paneKey }, 'reconciled'))
        }
      }
      console.info(LOG, 'ended sessions reconciled', { open: open.length, closed, restored })
    } catch (error) {
      console.error(LOG, 'reconciling ended sessions failed', error)
    }
  }

  private close(
    claim: { paneKey?: string | null; sessionId?: string },
    reason: LocalTaskRecommendationEndedReason
  ): boolean {
    const closed = closeLocalTaskRecommendationSession(this.deps.db, claim, reason, this.deps.now())
    if (closed) {
      this.deps.sessionEnded()
    }
    return closed
  }
}
