import {
  LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY,
  parseLocalTaskRecommendAgent
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
import type { LocalTasksDatabase } from '../local-tasks-database'
import type { LocalTasksService } from '../local-tasks-service'
import { runLocalTaskRecommendationAnalysis } from './local-task-recommendation-analysis'
import { LocalTaskRecommendationMonitor } from './local-task-recommendation-monitor'
import type { LocalTaskRecommendationPorts } from './local-task-recommendation-ports'
import { LocalTaskRecommendationQueue } from './local-task-recommendation-queue'
import { LocalTaskRecommendationSummaries } from './local-task-recommendation-summary'
import { settleLocalTaskRecommendation } from './local-task-recommendation-settle'

/**
 * Makes this library's host recommend tasks for its own sessions: the turn monitor, the analysis
 * queue, and the runner the recommendation service hands manual requests to. A read-only library
 * (another process owns it) gets none of them.
 */
export function startLocalTaskRecommendations(input: {
  db: LocalTasksDatabase
  service: LocalTasksService
  ports: LocalTaskRecommendationPorts
  installationId: () => string | null
}): () => void {
  const { db, service, ports } = input
  if (db.readOnly) {
    return () => {}
  }
  const now = Date.now
  const preference = () => {
    const key = LOCAL_TASK_RECOMMEND_AGENT_PREFERENCE_KEY
    return parseLocalTaskRecommendAgent(service.getPreferences([key]).values[key])
  }
  const queue: LocalTaskRecommendationQueue = new LocalTaskRecommendationQueue(
    (request, signal) =>
      runLocalTaskRecommendationAnalysis(
        { db, ports, now, preference, recorded: (row) => monitor.recorded(row) },
        request,
        signal
      ),
    (request) =>
      settleLocalTaskRecommendation(
        db,
        request,
        { kind: 'failed', code: 'queue_dropped' },
        {},
        now(),
        null
      )
  )
  const summaries = new LocalTaskRecommendationSummaries({
    db,
    ports,
    now,
    preference,
    enabled: () => service.closeSummary()
  })
  const monitor = new LocalTaskRecommendationMonitor({
    db,
    service,
    ports,
    now,
    installationId: input.installationId,
    analyze: (request) => queue.enqueue(request, false),
    sessionEnded: () => summaries.sweep()
  })
  const detach = service.recommendations.attachRunner({
    request: (request) => queue.enqueue(request, true),
    cancel: (id) => queue.cancel(id),
    expectContinuation: (continuation) => {
      if (monitor.watching) {
        monitor.sources.expectContinuation(continuation)
      }
    },
    expectSource: (source) => {
      // Why: with recommendation off nothing watches sessions, so the match could never happen.
      if (monitor.watching) {
        monitor.sources.expect(source)
      } else {
        console.info('[local-tasks:recommend]', 'source expectation ignored while off')
      }
    }
  })
  const stopMonitor = monitor.start()
  return () => {
    detach()
    stopMonitor()
    queue.dispose()
    summaries.dispose()
  }
}
