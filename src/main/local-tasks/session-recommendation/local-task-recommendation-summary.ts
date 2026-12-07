import type { LocalTaskRecommendAgent } from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-preferences'
import {
  parseLocalTaskSessionSummary,
  renderLocalTaskSessionSummaryPrompt
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-summary-prompt'
import type { LocalTasksDatabase } from '../local-tasks-database'
import type { LocalTaskRecommendationPorts } from './local-task-recommendation-ports'
import type { LocalTaskRecommendationRow } from './local-task-recommendation-rows'
import { readLocalTaskRecommendation } from './local-task-recommendation-store'
import {
  listLocalTaskRecommendationsWantingSummary,
  writeLocalTaskRecommendationSummary
} from './local-task-recommendation-summary-rows'

const LOG = '[local-tasks:recommend]'

type Deps = {
  db: LocalTasksDatabase
  ports: Pick<LocalTaskRecommendationPorts, 'workspace' | 'generate' | 'cancelGeneration'>
  now: () => number
  preference: () => LocalTaskRecommendAgent | null
  enabled: () => boolean
}

/**
 * Writes one or two sentences on what an ended session came to (Fartown/orca#203), from what the
 * row already keeps, so nothing is read from the workspace. One at a time, each row tried once per
 * run of Orca; a failure writes nothing and shows nothing.
 */
export class LocalTaskRecommendationSummaries {
  private readonly tried = new Map<string, number>()
  private work: Promise<void> = Promise.resolve()
  private running: { id: string; cwd: string } | null = null
  private disposed = false

  constructor(private readonly deps: Deps) {}

  /** Call when a session ended: queues every ended row whose summary is missing or behind. */
  sweep(): void {
    this.work = this.work
      .then(() => this.run())
      .catch((error) => {
        console.error(LOG, 'summarizing ended sessions failed', error)
      })
  }

  /** Settles once everything queued so far has run. */
  idle(): Promise<void> {
    return this.work
  }

  dispose(): void {
    this.disposed = true
    if (this.running) {
      this.deps.ports.cancelGeneration(this.running.id, this.running.cwd)
    }
  }

  private async run(): Promise<void> {
    const { db } = this.deps
    if (this.disposed || db.readOnly || !this.deps.enabled()) {
      return
    }
    for (const row of listLocalTaskRecommendationsWantingSummary(db, this.deps.now())) {
      if (this.disposed || !this.deps.enabled()) {
        return
      }
      if (this.tried.get(row.id) !== row.turns) {
        this.tried.set(row.id, row.turns)
        await this.summarize(row)
      }
    }
  }

  private async summarize(row: LocalTaskRecommendationRow): Promise<void> {
    const { db, ports } = this.deps
    const workspace = await ports.workspace(row.worktreeId).catch(() => null)
    if (!workspace?.local || this.disposed) {
      return
    }
    const started = this.deps.now()
    const id = `summary:${row.id}`
    this.running = { id, cwd: workspace.path }
    const generated = await ports
      .generate({
        id,
        prompt: renderLocalTaskSessionSummaryPrompt({
          title: row.draft?.kind === 'new' ? row.draft.task.title : row.title,
          turnNotes: row.turnNotes,
          lastReply: row.progressText
        }),
        cwd: workspace.path,
        surface: row.surface,
        agent: row.agent,
        chatSessionId: row.sessionId,
        preference: this.deps.preference()
      })
      .finally(() => {
        this.running = null
      })
    const text = generated.ok ? parseLocalTaskSessionSummary(generated.rawOutput) : null
    const facts = {
      agent: generated.agent,
      model: generated.model,
      durationMs: this.deps.now() - started
    }
    const current = readLocalTaskRecommendation(db, row.id)
    // Why re-read: the session may have come back while the agent wrote.
    if (!text || !current || current.closedAt === null || current.turns !== row.turns) {
      console.info(LOG, row.id, 'summary not written', {
        ...facts,
        code: generated.ok ? (text ? 'stale' : 'invalid_output') : generated.code
      })
      return
    }
    writeLocalTaskRecommendationSummary(db, row.id, {
      text,
      at: this.deps.now(),
      turns: row.turns
    })
    console.info(LOG, row.id, 'summary written', facts)
  }
}
