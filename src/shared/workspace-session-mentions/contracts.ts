import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const WORKSPACE_SESSION_MENTIONS_CAPABILITY = 'workspace-session-mentions.v1' as const
export const WORKSPACE_MENTION_RPC_NAMES = [
  'workspaceMentions.openView',
  'workspaceMentions.closeView',
  'workspaceMentions.list',
  'workspaceMentions.history',
  'workspaceMentions.submit'
] as const

const id = lazyZodSchema(() => z.string().min(1).max(4096))

export const mentionSourceSchema = lazyZodSchema(() =>
  z
    .object({
      worktreeId: id,
      paneKey: id.optional(),
      sessionId: id.optional(),
      terminal: id.optional()
    })
    .refine((source) => Boolean(source.paneKey || source.sessionId || source.terminal))
)

export const mentionViewSourceSchema = lazyZodSchema(() =>
  mentionSourceSchema.safeExtend({ viewId: z.uuid() })
)
export const mentionOpenViewParams = lazyZodSchema(() => z.object({ source: mentionSourceSchema }))
export const mentionCloseViewParams = lazyZodSchema(() => z.object({ subscriptionId: id }))
export const mentionViewFrameSchema = lazyZodSchema(() => z.object({ viewId: z.uuid() }))

const mentionCandidateSchema = lazyZodSchema(() =>
  z.object({
    recipientRef: id,
    title: z.string(),
    agent: z.string(),
    state: z.string(),
    paneKey: id,
    sessionId: id,
    updatedAt: z.number()
  })
)
export const mentionMessageSchema = lazyZodSchema(() =>
  z.object({
    messageId: id,
    threadId: id,
    direction: z.enum(['incoming', 'outgoing']),
    peerTitle: z.string(),
    body: z.string(),
    bodyStart: z.number().int().nonnegative().optional(),
    createdAt: z.number(),
    replyTo: id.nullable(),
    requestId: id.nullable()
  })
)
const body = lazyZodSchema(() =>
  z
    .string()
    .max(32_768)
    .refine((value) => value.trim().length > 0)
)
export const mentionActionSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('send'), recipientRef: id, body }),
    z.object({ kind: z.literal('reply'), messageId: id, body })
  ])
)
export const mentionReadParams = lazyZodSchema(() => z.object({ source: mentionViewSourceSchema }))
const historyCursor = lazyZodSchema(() =>
  z.object({
    sequence: z.number().int().positive(),
    bodyEnd: z.number().int().positive().optional()
  })
)
export const mentionHistoryParams = lazyZodSchema(() =>
  z.object({
    source: mentionViewSourceSchema,
    before: historyCursor.optional(),
    requestId: z.string().min(1).max(128).optional(),
    expectedBody: body.optional()
  })
)
export const mentionSubmitParams = lazyZodSchema(() =>
  z.object({
    source: mentionViewSourceSchema,
    requestId: z.string().min(1).max(128),
    action: mentionActionSchema
  })
)
export const mentionListResultSchema = lazyZodSchema(() =>
  z.object({ candidates: z.array(mentionCandidateSchema) })
)
export const mentionHistoryResultSchema = lazyZodSchema(() =>
  z.object({
    messages: z.array(mentionMessageSchema),
    nextBefore: historyCursor.nullable().default(null),
    storedRequestId: z.string().nullable().default(null),
    storedBodyMatches: z.boolean().optional()
  })
)
export const mentionReceiptSchema = lazyZodSchema(() =>
  z.object({
    messageId: id,
    threadId: id,
    state: z.literal('stored')
  })
)
export type MentionSource = z.infer<typeof mentionSourceSchema>
export type MentionCandidate = z.infer<typeof mentionCandidateSchema>
export type MentionMessage = z.infer<typeof mentionMessageSchema>
export type MentionAction = z.infer<typeof mentionActionSchema>
export type MentionReceipt = z.infer<typeof mentionReceiptSchema>

export type MentionHistoryPage = z.infer<typeof mentionHistoryResultSchema>
export type MentionHistoryCursor = z.infer<typeof historyCursor>
