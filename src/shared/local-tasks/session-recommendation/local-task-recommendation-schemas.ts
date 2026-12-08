import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  LOCAL_TASK_LABEL_MAX,
  LOCAL_TASK_LABELS_MAX,
  LOCAL_TASK_PROJECT_NAME_MAX,
  LOCAL_TASK_STATUS_CATEGORIES,
  LOCAL_TASK_STATUS_NAME_MAX
} from '../local-task-model'
import { clientOperationId as ClientOperationId } from '../local-tasks-rpc-params'

const id = lazyZodSchema(() => z.string().min(1).max(128))

/** A session as the library's own Orca names it: `hostId` is `local` or one of its `ssh:{t}`. */
export const LocalTaskSessionRef = lazyZodSchema(() =>
  z
    .object({
      hostId: z.string().min(1).max(512),
      worktreeId: z.string().min(1).max(4096),
      surface: z.enum(['terminal', 'chat']),
      paneKey: z.string().min(1).max(512).optional(),
      sessionId: id.optional()
    })
    .refine((ref) => Boolean(ref.paneKey ?? ref.sessionId), 'paneKey or sessionId')
)

/** Status, priority and labels default to the project's when left out. */
const RecommendationTaskFields = lazyZodSchema(() =>
  z.object({
    title: z.string().trim().min(1).max(200),
    description: z.string().max(4000),
    statusId: id.optional(),
    priority: z
      .union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
      .optional(),
    labels: z
      .array(z.string().trim().min(1).max(LOCAL_TASK_LABEL_MAX))
      .max(LOCAL_TASK_LABELS_MAX)
      .optional()
  })
)

/** A new task; `newProject` creates its project in the same write and wins over `projectId`. */
export const NewTaskDraft = lazyZodSchema(() =>
  z.object({
    kind: z.literal('new'),
    task: RecommendationTaskFields,
    projectId: id.nullable(),
    newProject: z
      .object({
        name: z.string().trim().min(1).max(LOCAL_TASK_PROJECT_NAME_MAX),
        prefix: z.string().trim().min(1).max(10),
        repoId: id
      })
      .optional(),
    parentId: id.nullable(),
    reason: z.string().max(300)
  })
)

export const RecommendationDraft = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    NewTaskDraft,
    z.object({
      kind: z.literal('existing'),
      taskId: id,
      reason: z.string().max(300),
      fallback: NewTaskDraft
    }),
    z.object({
      kind: z.literal('choose'),
      candidateIds: z.array(id).min(2).max(3),
      fallback: NewTaskDraft,
      reason: z.string().max(300)
    })
  ])
)

/** Fields the user changed; a regeneration keeps them. */
export const RecommendationEditedField = lazyZodSchema(() =>
  z.enum(['title', 'description', 'project', 'parent', 'status', 'priority', 'labels', 'target'])
)

export const LOCAL_TASK_RECOMMENDATION_STATES = [
  'counting',
  'analyzing',
  'pending',
  'entry',
  'linked',
  'preexisting'
] as const
export const LOCAL_TASK_RECOMMENDATION_ORIGINS = ['auto', 'manual', 'source'] as const
export const LOCAL_TASK_RECOMMENDATION_DRAFT_SOURCES = ['rule', 'model'] as const

export const RecommendationFailure = lazyZodSchema(() =>
  z.object({ code: z.string(), message: z.string() })
)

/** A linked task's new suggestion: only the fields that differ, against the task's revision then. */
export const RecommendationSuggestion = lazyZodSchema(() =>
  z.object({
    title: z.string().optional(),
    description: z.string().optional(),
    parentId: z.string().nullable().optional(),
    taskRevision: z.number().int().optional()
  })
)

export const LocalTaskRecommendation = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    session: LocalTaskSessionRef,
    state: z.enum(LOCAL_TASK_RECOMMENDATION_STATES),
    origin: z.enum(LOCAL_TASK_RECOMMENDATION_ORIGINS),
    draft: RecommendationDraft.nullable(),
    /** `rule`: built from the session itself, before or without an analysis. */
    draftSource: z.enum(LOCAL_TASK_RECOMMENDATION_DRAFT_SOURCES).nullable().optional(),
    /** What the session itself shows, for a list of drafts away from their panes (#203). */
    title: z.string().nullable().optional(),
    agent: z.string().nullable().optional(),
    providerSessionId: z.string().nullable().optional(),
    branch: z.string().nullable().optional(),
    cwd: z.string().nullable().optional(),
    transcriptPath: z.string().nullable().optional(),
    progress: z.object({ text: z.string(), at: z.number() }).nullable().optional(),
    /** One or two sentences on what the session came to, written after it ended. */
    summary: z.object({ text: z.string(), at: z.number() }).nullable().optional(),
    /** Set once the session ended; such a row is listed under `closed`, never among open rows. */
    closedAt: z.number().nullable().optional(),
    createdAt: z.number().optional(),
    editedFields: z.array(RecommendationEditedField),
    failure: RecommendationFailure.nullable(),
    taskId: z.string().nullable(),
    suggestion: RecommendationSuggestion.nullable(),
    updatedAt: z.number(),
    revision: z.number().int()
  })
)

/** `localTasks.recommendations.list`: the library's open rows, without `counting` ones. */
/** As stored on the row: `turns` is how many turns the summary covered. */
export const LocalTaskSessionSummary = lazyZodSchema(() =>
  z.object({ text: z.string().min(1), at: z.number(), turns: z.number().int() })
)
export type LocalTaskSessionSummary = z.infer<typeof LocalTaskSessionSummary>

export const LocalTaskSessionLinkSummary = lazyZodSchema(() =>
  z.object({ linkId: z.string(), taskId: z.string(), text: z.string(), at: z.number() })
)
export type LocalTaskSessionLinkSummary = z.infer<typeof LocalTaskSessionLinkSummary>

export const LocalTaskRecommendationsList = lazyZodSchema(() => z.object({}))

export const LocalTaskRecommendationsListResult = lazyZodSchema(() =>
  z.object({
    recommendations: z.array(LocalTaskRecommendation),
    /** Drafts of ended sessions still waiting for an answer; older hosts send none. */
    closed: z.array(LocalTaskRecommendation).optional(),
    /** What ended sessions already filed under a task came to, by session link. */
    summaries: z.array(LocalTaskSessionLinkSummary).optional()
  })
)

/** Manual generation or regeneration; `keep` carries the fields the user changed. */
export const LocalTaskRecommendationGenerate = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    session: LocalTaskSessionRef,
    keep: z
      .object({ draft: RecommendationDraft, editedFields: z.array(RecommendationEditedField) })
      .optional()
  })
)

/** Stops the analysis in progress. */
export const LocalTaskRecommendationCancel = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    id
  })
)

/** Saves the card's draft when it closes. */
export const LocalTaskRecommendationEdit = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    id,
    expectedRevision: z.number().int(),
    draft: RecommendationDraft,
    editedFields: z.array(RecommendationEditedField)
  })
)

/** `choice` is required for a `choose` draft only; `statusNames` names a new project's statuses. */
export const LocalTaskRecommendationConfirm = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    id,
    expectedRevision: z.number().int(),
    draft: RecommendationDraft,
    choice: z.union([z.object({ taskId: id }), z.object({ newTask: z.literal(true) })]).optional(),
    statusNames: z
      .partialRecord(
        z.enum(LOCAL_TASK_STATUS_CATEGORIES),
        z.string().trim().min(1).max(LOCAL_TASK_STATUS_NAME_MAX)
      )
      .optional()
  })
)

export const LocalTaskRecommendationConfirmResult = lazyZodSchema(() =>
  z.discriminatedUnion('outcome', [
    z.object({
      outcome: z.literal('linked'),
      taskId: z.string(),
      linkId: z.string(),
      projectId: z.string().optional()
    }),
    z.object({ outcome: z.literal('already'), taskId: z.string(), linkId: z.string() }),
    z.object({ outcome: z.literal('stale'), recommendation: LocalTaskRecommendation }),
    z.object({ outcome: z.literal('conflict'), linkedTaskId: z.string() })
  ])
)

/** Declines a pending recommendation. */
export const LocalTaskRecommendationDismiss = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    id,
    expectedRevision: z.number().int()
  })
)

/** Applies or drops a linked session's new suggestion. */
export const LocalTaskRecommendationResolveSuggestion = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    id,
    expectedRevision: z.number().int(),
    decision: z.enum(['apply', 'ignore'])
  })
)

/**
 * Where a terminal fork or handoff will show up. The launching client does not know the new pane
 * yet, so the host matches the next session there and recommends the source session's task.
 */
export const LocalTaskRecommendationSourceExpectation = lazyZodSchema(() =>
  z.object({
    hostId: z.string().min(1).max(512),
    worktreeId: z.string().min(1).max(4096),
    agent: z.string().min(1).max(64).optional(),
    /** The source's own pane, which must never match itself. */
    excludePaneKey: z.string().min(1).max(512).optional()
  })
)

/** Moves an ended session's draft onto the new session opened to carry on its work. */
export const LocalTaskRecommendationRebind = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    id,
    expectedRevision: z.number().int(),
    /** Where the new session is about to open; the host moves the draft when it appears there. */
    expect: LocalTaskRecommendationSourceExpectation
  })
)

export const LocalTaskRecommendationSeed = lazyZodSchema(() =>
  z.object({
    clientOperationId: ClientOperationId,
    expect: LocalTaskRecommendationSourceExpectation,
    sourceTaskId: id,
    origin: z.enum(['fork', 'handoff'])
  })
)

/** Result of every write but confirm and seed. */
export const LocalTaskRecommendationWriteResult = lazyZodSchema(() =>
  z.object({
    recommendation: LocalTaskRecommendation
  })
)

export type LocalTaskSessionRef = z.infer<typeof LocalTaskSessionRef>
export type NewTaskDraft = z.infer<typeof NewTaskDraft>
export type RecommendationDraft = z.infer<typeof RecommendationDraft>
export type RecommendationEditedField = z.infer<typeof RecommendationEditedField>
export type RecommendationFailure = z.infer<typeof RecommendationFailure>
export type RecommendationSuggestion = z.infer<typeof RecommendationSuggestion>
export type LocalTaskRecommendationState = (typeof LOCAL_TASK_RECOMMENDATION_STATES)[number]
export type LocalTaskRecommendationOrigin = (typeof LOCAL_TASK_RECOMMENDATION_ORIGINS)[number]
export type LocalTaskRecommendation = z.infer<typeof LocalTaskRecommendation>
export type LocalTaskRecommendationGenerate = z.infer<typeof LocalTaskRecommendationGenerate>
export type LocalTaskRecommendationCancel = z.infer<typeof LocalTaskRecommendationCancel>
export type LocalTaskRecommendationEdit = z.infer<typeof LocalTaskRecommendationEdit>
export type LocalTaskRecommendationConfirm = z.infer<typeof LocalTaskRecommendationConfirm>
export type LocalTaskRecommendationConfirmResult = z.infer<
  typeof LocalTaskRecommendationConfirmResult
>
export type LocalTaskRecommendationDismiss = z.infer<typeof LocalTaskRecommendationDismiss>
export type LocalTaskRecommendationRebind = z.infer<typeof LocalTaskRecommendationRebind>
export type LocalTaskRecommendationResolveSuggestion = z.infer<
  typeof LocalTaskRecommendationResolveSuggestion
>
export type LocalTaskRecommendationSourceExpectation = z.infer<
  typeof LocalTaskRecommendationSourceExpectation
>
export type LocalTaskRecommendationSeed = z.infer<typeof LocalTaskRecommendationSeed>
