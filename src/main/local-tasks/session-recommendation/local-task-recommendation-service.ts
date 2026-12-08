import { z, type ZodType } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { toLocalTaskOwnedHostId } from '../../../shared/local-tasks/local-task-endpoint-ids'
import {
  failureSchema,
  writeResultSchema
} from '../../../shared/local-tasks/local-task-result-schemas'
import type {
  LocalTaskEventSource,
  LocalTaskFailure,
  LocalTaskResult
} from '../../../shared/local-tasks/local-task-types'
import {
  LocalTaskRecommendation,
  LocalTaskRecommendationConfirmResult,
  type LocalTaskRecommendationCancel,
  type LocalTaskRecommendationConfirm,
  type LocalTaskRecommendationDismiss,
  type LocalTaskRecommendationEdit,
  type LocalTaskRecommendationGenerate,
  type LocalTaskRecommendationRebind,
  type LocalTaskRecommendationResolveSuggestion,
  type LocalTaskRecommendationSeed,
  type LocalTaskRecommendationSourceExpectation,
  type LocalTaskSessionLinkSummary,
  type LocalTaskSessionRef
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { LocalTasksDatabase } from '../local-tasks-database'
import { runLocalTaskWrite } from '../local-task-mutation-receipts'
import {
  confirmLocalTaskRecommendation,
  resolveLocalTaskRecommendationSuggestion
} from './local-task-recommendation-confirm'
import { listClosedLocalTaskRecommendationDrafts } from './local-task-recommendation-closed-rows'
import {
  isLocalTaskRecommendationRebindable,
  type LocalTaskRecommendationExpectedContinuation
} from './local-task-recommendation-rebind'
import { toLocalTaskRecommendation } from './local-task-recommendation-rows'
import { listLocalTaskSessionLinkSummaries } from './local-task-recommendation-summary-rows'
import { readLocalTask } from '../local-task-store'
import {
  dismissLocalTaskRecommendation,
  editLocalTaskRecommendation,
  findOpenLocalTaskRecommendation,
  insertLocalTaskRecommendation,
  listOpenLocalTaskRecommendations,
  readLocalTaskRecommendation,
  transitionLocalTaskRecommendation
} from './local-task-recommendation-store'

/** One analysis to run; a result whose `generation` no longer matches the row is dropped. */
export type LocalTaskRecommendationRequest = {
  id: string
  generation: number
  session: LocalTaskSessionRef
  /** A linked session's analysis yields a suggestion for its task, not a new draft. */
  linked: boolean
}

/** A fork or handoff on its way; the next session matching it is recommended `sourceTaskId`. */
export type LocalTaskRecommendationExpectedSource = LocalTaskRecommendationSourceExpectation & {
  sourceTaskId: string
  origin: LocalTaskRecommendationSeed['origin']
}

/** Runs analyses for this library; attached where the host can run an agent. */
export type LocalTaskRecommendationRunner = {
  request(request: LocalTaskRecommendationRequest): void
  cancel(id: string): void
  expectSource(source: LocalTaskRecommendationExpectedSource): void
  expectContinuation(continuation: LocalTaskRecommendationExpectedContinuation): void
}

type RowResult = LocalTaskResult<{ recommendation: LocalTaskRecommendation }>
type SeedWrite = { ok: true } | LocalTaskFailure

const ROW_RESULT = writeResultSchema({ recommendation: LocalTaskRecommendation })
const EMPTY_RESULT = writeResultSchema({})
const CONFIRM_RESULT = lazyZodSchema(() =>
  z.union([
    z.intersection(z.object({ ok: z.literal(true) }), LocalTaskRecommendationConfirmResult),
    failureSchema
  ])
)
const UNAVAILABLE: LocalTaskFailure = { ok: false, code: 'recommendation_unavailable' }

/** The library's session recommendations: rows, their writes, and the analysis runner's hand-off. */
export class LocalTaskRecommendationService {
  private runner: LocalTaskRecommendationRunner | null = null

  constructor(
    private readonly db: LocalTasksDatabase,
    private readonly now: () => number
  ) {}

  attachRunner(runner: LocalTaskRecommendationRunner): () => void {
    this.runner = runner
    return () => {
      if (this.runner === runner) {
        this.runner = null
      }
    }
  }

  list(): {
    recommendations: LocalTaskRecommendation[]
    closed: LocalTaskRecommendation[]
    summaries: LocalTaskSessionLinkSummary[]
  } {
    return {
      recommendations: listOpenLocalTaskRecommendations(this.db).map(toLocalTaskRecommendation),
      closed: listClosedLocalTaskRecommendationDrafts(this.db).map(toLocalTaskRecommendation),
      summaries: listLocalTaskSessionLinkSummaries(this.db)
    }
  }

  /** Manual generation and regeneration; a session already being analyzed answers busy. */
  generate(input: LocalTaskRecommendationGenerate): RowResult | LocalTaskFailure {
    const runner = this.runner
    if (!runner) {
      return UNAVAILABLE
    }
    const asked: { request?: LocalTaskRecommendationRequest } = {}
    const result = this.write(
      input.clientOperationId,
      'generate',
      input,
      ROW_RESULT,
      (now): RowResult => {
        const hostId = toLocalTaskOwnedHostId(input.session.hostId)
        if (!hostId) {
          return { ok: false, code: 'host_not_owned' }
        }
        const session = { ...input.session, hostId }
        const row = findOpenLocalTaskRecommendation(this.db, session)
        if (row?.state === 'analyzing') {
          return { ok: false, code: 'recommendation_busy' }
        }
        // Why entry: a declined or unlinked row's old edits would come back on a fresh analysis.
        const kept = input.keep
          ? { draft: input.keep.draft, editedFields: input.keep.editedFields }
          : row?.state === 'entry'
            ? { editedFields: [] }
            : {}
        const next = row
          ? transitionLocalTaskRecommendation(
              this.db,
              row.id,
              [row.state],
              row.state === 'linked' ? 'linked' : 'analyzing',
              {
                generation: row.generation + 1,
                failure: null,
                // Why: a person asked, so a "nothing to track" answer is shown, not kept quiet.
                origin: 'manual',
                ...(row.state === 'linked' ? {} : kept)
              },
              now
            )
          : {
              ok: true as const,
              row: insertLocalTaskRecommendation(
                this.db,
                { session, state: 'analyzing', origin: 'manual', generation: 1, ...kept },
                now
              )
            }
        if (!next.ok || !next.row) {
          return { ok: false, code: 'stale' }
        }
        asked.request = {
          id: next.row.id,
          generation: next.row.generation,
          session: toLocalTaskRecommendation(next.row).session,
          linked: next.row.state === 'linked'
        }
        return { ok: true, recommendation: toLocalTaskRecommendation(next.row) }
      }
    )
    // Why after the write: a replayed operation id ran nothing, so it asks for nothing either.
    if (result.ok && asked.request) {
      runner.request(asked.request)
    }
    return result
  }

  /** Stops the analysis in progress; a row with nothing running comes back as it is. */
  cancel(input: LocalTaskRecommendationCancel): RowResult | LocalTaskFailure {
    const outcome = { stopped: false }
    const result = this.write(
      input.clientOperationId,
      'cancel',
      input,
      ROW_RESULT,
      (now): RowResult => {
        const row = readLocalTaskRecommendation(this.db, input.id)
        if (!row || row.closedAt !== null) {
          return { ok: false, code: 'not_found' }
        }
        if (row.state !== 'analyzing' && row.state !== 'linked') {
          return { ok: true, recommendation: toLocalTaskRecommendation(row) }
        }
        const to = row.state === 'linked' ? 'linked' : row.draft ? 'pending' : 'entry'
        const moved = transitionLocalTaskRecommendation(
          this.db,
          row.id,
          [row.state],
          to,
          { generation: row.generation + 1 },
          now
        )
        outcome.stopped = moved.ok
        return moved.ok
          ? { ok: true, recommendation: toLocalTaskRecommendation(moved.row) }
          : { ok: false, code: 'stale' }
      }
    )
    if (result.ok && outcome.stopped) {
      this.runner?.cancel(input.id)
    }
    return result
  }

  edit(input: LocalTaskRecommendationEdit) {
    return this.write(input.clientOperationId, 'edit', input, ROW_RESULT, (now) =>
      editLocalTaskRecommendation(this.db, input, now)
    )
  }

  confirm(
    input: LocalTaskRecommendationConfirm,
    source: LocalTaskEventSource,
    selfInstallationId?: string | null
  ) {
    return this.write(input.clientOperationId, 'confirm', input, CONFIRM_RESULT, (now) =>
      confirmLocalTaskRecommendation(this.db, input, source, now, selfInstallationId)
    )
  }

  dismiss(input: LocalTaskRecommendationDismiss) {
    return this.write(input.clientOperationId, 'dismiss', input, ROW_RESULT, (now) =>
      dismissLocalTaskRecommendation(this.db, input, now)
    )
  }

  /** Registers where a new session will carry on an ended one; the runner moves the draft there. */
  rebind(input: LocalTaskRecommendationRebind): SeedWrite {
    const runner = this.runner
    if (!runner) {
      return UNAVAILABLE
    }
    const hostId = toLocalTaskOwnedHostId(input.expect.hostId)
    const check = (): SeedWrite =>
      !hostId
        ? { ok: false, code: 'host_not_owned' }
        : isLocalTaskRecommendationRebindable(this.db, input.id, input.expectedRevision)
          ? { ok: true }
          : { ok: false, code: 'stale' }
    const result = this.write(input.clientOperationId, 'rebind', input, EMPTY_RESULT, check)
    if (result.ok && hostId) {
      runner.expectContinuation({ ...input.expect, hostId, recommendationId: input.id })
    }
    return result
  }

  resolveSuggestion(input: LocalTaskRecommendationResolveSuggestion, source: LocalTaskEventSource) {
    return this.write(input.clientOperationId, 'resolveSuggestion', input, ROW_RESULT, (now) =>
      resolveLocalTaskRecommendationSuggestion(this.db, input, source, now)
    )
  }

  /** Registers where a fork or handoff will appear; the runner matches it when it does. */
  seed(input: LocalTaskRecommendationSeed): SeedWrite {
    const runner = this.runner
    if (!runner) {
      return UNAVAILABLE
    }
    const asked: { source?: LocalTaskRecommendationExpectedSource } = {}
    const result = this.write(
      input.clientOperationId,
      'seed',
      input,
      EMPTY_RESULT,
      (): SeedWrite => {
        const hostId = toLocalTaskOwnedHostId(input.expect.hostId)
        if (!hostId) {
          return { ok: false, code: 'host_not_owned' }
        }
        if (!readLocalTask(this.db, input.sourceTaskId)) {
          return { ok: false, code: 'not_found' }
        }
        asked.source = {
          ...input.expect,
          hostId,
          sourceTaskId: input.sourceTaskId,
          origin: input.origin
        }
        return { ok: true }
      }
    )
    if (result.ok && asked.source) {
      runner.expectSource(asked.source)
    }
    return result
  }

  private write<T extends { ok: boolean }>(
    operationId: string,
    method: string,
    params: unknown,
    schema: ZodType<T>,
    operation: (now: number) => T
  ): T | LocalTaskFailure {
    return runLocalTaskWrite(
      this.db,
      this.now(),
      operationId,
      `recommendations.${method}`,
      params,
      schema,
      operation
    )
  }
}
