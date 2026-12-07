import * as z from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import {
  LOCAL_TASK_RECOMMENDATION_DRAFT_SOURCES,
  LOCAL_TASK_RECOMMENDATION_ORIGINS,
  LOCAL_TASK_RECOMMENDATION_STATES,
  RecommendationDraft,
  RecommendationEditedField,
  RecommendationFailure,
  RecommendationSuggestion,
  LocalTaskSessionSummary,
  type LocalTaskRecommendation,
  type LocalTaskRecommendationOrigin,
  type LocalTaskRecommendationState
} from '../../../shared/local-tasks/session-recommendation/local-task-recommendation-schemas'
import type { SqliteRow } from '../../sqlite/sqlite-statement'
import {
  rowNullableNumber,
  rowNullableString,
  rowNumber,
  rowString
} from '../local-tasks-sqlite-row'

const RecommendationSource = lazyZodSchema(() =>
  z.object({
    origin: z.enum(['fork', 'handoff', 'chat-fork']),
    taskId: z.string()
  })
)
export type LocalTaskRecommendationSource = z.infer<typeof RecommendationSource>
export type LocalTaskRecommendationDraftSource =
  (typeof LOCAL_TASK_RECOMMENDATION_DRAFT_SOURCES)[number]
/** `exited`: the host saw the session end; `reconciled`: it was gone when the host came back. */
export type LocalTaskRecommendationEndedReason = 'exited' | 'reconciled'

/** Every column; the client sees `toLocalTaskRecommendation` of it. */
export type LocalTaskRecommendationRow = {
  id: string
  hostId: string
  worktreeId: string
  surface: 'terminal' | 'chat'
  paneKey: string | null
  sessionId: string | null
  providerSessionId: string | null
  agent: string | null
  state: LocalTaskRecommendationState
  origin: LocalTaskRecommendationOrigin
  turns: number
  autoUsed: boolean
  generation: number
  draft: RecommendationDraft | null
  /** `rule`: the session's own title and project; `model`: an analysis wrote it. */
  draftSource: LocalTaskRecommendationDraftSource | null
  /** The session's name as the host last saw it. */
  title: string | null
  /** One line per finished turn, oldest first, for an analysis that cannot read the whole talk. */
  turnNotes: string[]
  branch: string | null
  /** Where the agent runs; a resume starts there. */
  cwd: string | null
  transcriptPath: string | null
  /** The agent's last words of its newest turn. */
  progressText: string | null
  progressAt: number | null
  /** What the session came to, written once it ended; `turns` is how many it covered. */
  summary: LocalTaskSessionSummary | null
  /** Why a closed row closed: its session ended; null when a newer session took its pane. */
  endedReason: LocalTaskRecommendationEndedReason | null
  editedFields: RecommendationEditedField[]
  failure: RecommendationFailure | null
  source: LocalTaskRecommendationSource | null
  taskId: string | null
  linkId: string | null
  suggestion: RecommendationSuggestion | null
  /** Evaluation facts only (agent, model, timing, sizes); never conversation text. */
  meta: Record<string, unknown> | null
  closedAt: number | null
  createdAt: number
  updatedAt: number
  revision: number
}

export type LocalTaskRecommendationPatch = Partial<
  Pick<
    LocalTaskRecommendationRow,
    | 'providerSessionId'
    | 'agent'
    | 'origin'
    | 'turns'
    | 'autoUsed'
    | 'generation'
    | 'draft'
    | 'draftSource'
    | 'title'
    | 'turnNotes'
    | 'branch'
    | 'cwd'
    | 'transcriptPath'
    | 'progressText'
    | 'progressAt'
    | 'endedReason'
    | 'editedFields'
    | 'failure'
    | 'source'
    | 'taskId'
    | 'linkId'
    | 'suggestion'
    | 'meta'
    | 'closedAt'
  >
>

function parsedColumn<T>(row: SqliteRow, column: string, schema: z.ZodType<T>): T | null {
  const text = rowNullableString(row, column)
  if (text === null) {
    return null
  }
  try {
    const parsed = schema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

function isState(value: string): value is LocalTaskRecommendationState {
  return LOCAL_TASK_RECOMMENDATION_STATES.some((state) => state === value)
}

function draftSourceOf(value: string | null): LocalTaskRecommendationDraftSource | null {
  return LOCAL_TASK_RECOMMENDATION_DRAFT_SOURCES.find((source) => source === value) ?? null
}

function endedReasonOf(value: string | null): LocalTaskRecommendationEndedReason | null {
  return value === 'exited' || value === 'reconciled' ? value : null
}

function isOrigin(value: string): value is LocalTaskRecommendationOrigin {
  return LOCAL_TASK_RECOMMENDATION_ORIGINS.some((origin) => origin === value)
}

/** A stored row, or null when its state, origin or surface is not one this version knows. */
export function toLocalTaskRecommendationRow(row: SqliteRow): LocalTaskRecommendationRow | null {
  const state = rowString(row, 'state')
  const origin = rowString(row, 'origin')
  const surface = rowString(row, 'surface')
  if (!isState(state) || !isOrigin(origin) || (surface !== 'terminal' && surface !== 'chat')) {
    return null
  }
  return {
    id: rowString(row, 'id'),
    hostId: rowString(row, 'host_id'),
    worktreeId: rowString(row, 'worktree_id'),
    surface,
    paneKey: rowNullableString(row, 'pane_key'),
    sessionId: rowNullableString(row, 'session_id'),
    providerSessionId: rowNullableString(row, 'provider_session_id'),
    agent: rowNullableString(row, 'agent'),
    state,
    origin,
    turns: rowNumber(row, 'turns'),
    autoUsed: rowNumber(row, 'auto_used') !== 0,
    generation: rowNumber(row, 'generation'),
    draft: parsedColumn(row, 'draft_json', RecommendationDraft),
    draftSource: draftSourceOf(rowNullableString(row, 'draft_source')),
    title: rowNullableString(row, 'title'),
    turnNotes: parsedColumn(row, 'turn_notes_json', z.array(z.string())) ?? [],
    branch: rowNullableString(row, 'branch'),
    cwd: rowNullableString(row, 'cwd'),
    transcriptPath: rowNullableString(row, 'transcript_path'),
    progressText: rowNullableString(row, 'progress_text'),
    progressAt: rowNullableNumber(row, 'progress_at'),
    summary: parsedColumn(row, 'summary_json', LocalTaskSessionSummary),
    endedReason: endedReasonOf(rowNullableString(row, 'ended_reason')),
    editedFields: parsedColumn(row, 'edited_json', z.array(RecommendationEditedField)) ?? [],
    failure: parsedColumn(row, 'failure_json', RecommendationFailure),
    source: parsedColumn(row, 'source_json', RecommendationSource),
    taskId: rowNullableString(row, 'task_id'),
    linkId: rowNullableString(row, 'link_id'),
    suggestion: parsedColumn(row, 'suggestion_json', RecommendationSuggestion),
    meta: parsedColumn(row, 'meta_json', z.record(z.string(), z.unknown())),
    closedAt: rowNullableNumber(row, 'closed_at'),
    createdAt: rowNumber(row, 'created_at'),
    updatedAt: rowNumber(row, 'updated_at'),
    revision: rowNumber(row, 'revision')
  }
}

export type SqlValue = string | number | null
const PATCH_COLUMNS = {
  providerSessionId: 'provider_session_id',
  agent: 'agent',
  origin: 'origin',
  turns: 'turns',
  autoUsed: 'auto_used',
  generation: 'generation',
  draft: 'draft_json',
  draftSource: 'draft_source',
  title: 'title',
  turnNotes: 'turn_notes_json',
  branch: 'branch',
  cwd: 'cwd',
  transcriptPath: 'transcript_path',
  progressText: 'progress_text',
  progressAt: 'progress_at',
  endedReason: 'ended_reason',
  editedFields: 'edited_json',
  failure: 'failure_json',
  source: 'source_json',
  taskId: 'task_id',
  linkId: 'link_id',
  suggestion: 'suggestion_json',
  meta: 'meta_json',
  closedAt: 'closed_at'
} as const satisfies { [K in keyof LocalTaskRecommendationPatch]-?: string }

type PatchKey = keyof typeof PATCH_COLUMNS

function isPatchKey(key: string): key is PatchKey {
  return key in PATCH_COLUMNS
}

function encodePatchValue(key: PatchKey, value: unknown): SqlValue {
  if (key === 'autoUsed') {
    return value ? 1 : 0
  }
  if (PATCH_COLUMNS[key].endsWith('_json')) {
    return value === null ? null : JSON.stringify(value)
  }
  return typeof value === 'string' || typeof value === 'number' ? value : null
}

/** The columns and stored values a patch sets; fields left undefined stay as they are. */
export function recommendationPatchEntries(
  patch: LocalTaskRecommendationPatch
): [string, SqlValue][] {
  return Object.entries(PATCH_COLUMNS).flatMap(([key, column]): [string, SqlValue][] => {
    if (!isPatchKey(key)) {
      return []
    }
    const value: unknown = patch[key]
    return value === undefined ? [] : [[column, encodePatchValue(key, value)]]
  })
}

export function toLocalTaskRecommendation(
  row: LocalTaskRecommendationRow
): LocalTaskRecommendation {
  return {
    id: row.id,
    session: {
      hostId: row.hostId,
      worktreeId: row.worktreeId,
      surface: row.surface,
      ...(row.paneKey ? { paneKey: row.paneKey } : {}),
      ...(row.sessionId ? { sessionId: row.sessionId } : {})
    },
    state: row.state,
    origin: row.origin,
    draft: row.draft,
    draftSource: row.draftSource,
    title: row.title,
    agent: row.agent,
    providerSessionId: row.providerSessionId,
    branch: row.branch,
    cwd: row.cwd,
    transcriptPath: row.transcriptPath,
    progress:
      row.progressText && row.progressAt !== null
        ? { text: row.progressText, at: row.progressAt }
        : null,
    // Why closed only: once the session runs again its last reply is newer than the summary.
    summary:
      row.summary && row.closedAt !== null ? { text: row.summary.text, at: row.summary.at } : null,
    closedAt: row.closedAt,
    createdAt: row.createdAt,
    editedFields: row.editedFields,
    failure: row.failure,
    taskId: row.taskId,
    suggestion: row.suggestion,
    updatedAt: row.updatedAt,
    revision: row.revision
  }
}
