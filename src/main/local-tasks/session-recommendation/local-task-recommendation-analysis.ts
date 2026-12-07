import { parseLocalTaskRecommendationOutput } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-output'
import type { LocalTaskRecommendAgent } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { gatherLocalTaskRecommendationContext } from './local-task-recommendation-context'
import type {
  LocalTaskRecommendationConversation,
  LocalTaskRecommendationPorts
} from './local-task-recommendation-ports'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'
import type { LocalTaskRecommendationRequest } from './local-task-recommendation-service'
import {
  settleLocalTaskRecommendation,
  type LocalTaskRecommendationSettlement
} from './local-task-recommendation-settle'
import { readLocalTaskRecommendation } from './local-task-recommendation-store'

export type LocalTaskRecommendationAnalysisDeps = {
  db: LocalTasksDatabase
  ports: LocalTaskRecommendationPorts
  now: () => number
  preference: () => LocalTaskRecommendAgent | null
  recorded: (row: LocalTaskRecommendationRow) => LocalTaskRecommendationConversation | undefined
}

/**
 * One analysis: read the session's material, run the agent on this host, check its answer and
 * write it back. A stop aborts `signal`; the row's generation then already moved on, so nothing
 * here writes after it. The state change it logs carries ids, timing and codes, never text.
 */
export async function runLocalTaskRecommendationAnalysis(
  deps: LocalTaskRecommendationAnalysisDeps,
  request: LocalTaskRecommendationRequest,
  signal: AbortSignal
): Promise<void> {
  try {
    await analyze(deps, request, signal)
  } catch (error) {
    console.error('[local-tasks:recommend]', request.id, 'analysis threw', error)
    // Why: an unexpected throw would leave the row analyzing until Orca restarts.
    settleLocalTaskRecommendation(
      deps.db,
      request,
      { kind: 'failed', code: 'agent_failed' },
      { threw: true },
      deps.now(),
      null
    )
  }
}

async function analyze(
  deps: LocalTaskRecommendationAnalysisDeps,
  request: LocalTaskRecommendationRequest,
  signal: AbortSignal
): Promise<void> {
  const { db, ports } = deps
  const started = deps.now()
  const row = readLocalTaskRecommendation(db, request.id)
  if (!row || row.closedAt !== null || row.generation !== request.generation) {
    return
  }
  const gathered = await gatherLocalTaskRecommendationContext(db, ports, row, deps.recorded(row))
  if (signal.aborted) {
    return
  }
  const settle = (
    settlement: LocalTaskRecommendationSettlement,
    facts: Record<string, unknown>
  ): void => {
    const durationMs = deps.now() - started
    const library = gathered.ok ? { tasks: gathered.tasks, projects: gathered.projects } : null
    settleLocalTaskRecommendation(
      db,
      request,
      settlement,
      { ...facts, durationMs },
      deps.now(),
      library,
      gathered.ok ? gathered.fallback : null
    )
  }
  if (!gathered.ok) {
    settle({ kind: 'failed', code: gathered.code }, {})
    return
  }
  const stop = () => ports.cancelGeneration(request.id, gathered.cwd)
  signal.addEventListener('abort', stop, { once: true })
  const generated = await ports
    .generate({
      id: request.id,
      prompt: gathered.prompt,
      cwd: gathered.cwd,
      surface: row.surface,
      agent: gathered.agent,
      chatSessionId: row.sessionId,
      preference: deps.preference()
    })
    .finally(() => signal.removeEventListener('abort', stop))
  if (signal.aborted) {
    return
  }
  const facts = { agent: generated.agent, model: generated.model, contextChars: gathered.size }
  if (!generated.ok) {
    // Why canceled reads as a failure: only a stop cancels the lane, and a stop aborts first.
    settle(
      { kind: 'failed', code: generated.code === 'canceled' ? 'agent_failed' : generated.code },
      facts
    )
    return
  }
  const outcome = parseLocalTaskRecommendationOutput(generated.rawOutput, gathered.scope)
  settle({ kind: 'outcome', outcome }, facts)
}
