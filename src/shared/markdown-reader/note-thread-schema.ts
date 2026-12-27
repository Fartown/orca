import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { NOTE_REPLIES_MAX, NOTE_REPLY_BODY_MAX_LENGTH } from './note-thread'

export const AgentNameSchema = lazyZodSchema(() => z.string().min(1).max(200))

export const NoteReplyBodySchema = lazyZodSchema(() =>
  z
    .string()
    .max(NOTE_REPLY_BODY_MAX_LENGTH)
    .refine((body) => body.trim().length > 0, 'Missing reply text')
)

export const NoteReplySchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(200),
    body: NoteReplyBodySchema,
    author: AgentNameSchema.optional(),
    fromReader: z.literal(true).optional(),
    createdAt: z.number().finite(),
    updatedAt: z.number().finite().optional()
  })
)

export const NoteRepliesSchema = lazyZodSchema(() => z.array(NoteReplySchema).max(NOTE_REPLIES_MAX))

export const NoteResolutionSchema = lazyZodSchema(() =>
  z.object({
    at: z.number().finite(),
    by: AgentNameSchema.optional(),
    fromReader: z.literal(true).optional()
  })
)
