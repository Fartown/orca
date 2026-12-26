import * as z from 'zod'
import { DiffCommentDeliverySnapshotSchema } from '../file-review/diff-comment-schema'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  AgentNameSchema,
  NoteRepliesSchema,
  NoteReplyBodySchema,
  NoteReplySchema,
  NoteResolutionSchema
} from './note-thread-schema'

export const NoteThreadChangesSchema = lazyZodSchema(() => {
  const id = z.string().min(1).max(200)
  const ids = z.array(z.string()).min(1)
  return z
    .array(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('reply'), id: z.string(), reply: NoteReplySchema }),
        z.object({
          type: z.literal('edit-reply'),
          id: z.string(),
          replyId: id,
          body: NoteReplyBodySchema,
          at: z.number().finite()
        }),
        z.object({ type: z.literal('remove-reply'), id: z.string(), replyId: id }),
        z.object({ type: z.literal('resolve'), ids, resolution: NoteResolutionSchema }),
        z.object({ type: z.literal('reopen'), ids }),
        z.object({
          type: z.literal('sent'),
          notes: z
            .array(
              z.object({
                ...DiffCommentDeliverySnapshotSchema.shape,
                replies: NoteRepliesSchema.optional()
              })
            )
            .min(1),
          at: z.number().finite(),
          to: AgentNameSchema.optional()
        })
      ])
    )
    .max(100)
})
