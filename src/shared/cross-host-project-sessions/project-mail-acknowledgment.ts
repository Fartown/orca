import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const PROJECT_MAIL_ACK_MAX_ITEMS = 50
export const PROJECT_CLIENT_MAIL_RECEIPT_KIND = 'project_client_receipt'

export const ProjectMailRejectionReasonSchema = lazyZodSchema(() =>
  z.enum([
    'unauthorized',
    'project_out_of_scope',
    'recipient_gone',
    'managed_worker',
    'delivery_failed'
  ])
)

export const ProjectMailAdmissionOutcomeSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('stored') }),
    z.strictObject({ kind: z.literal('rejected'), reason: ProjectMailRejectionReasonSchema })
  ])
)

export const ProjectMailAcknowledgmentSchema = lazyZodSchema(() =>
  z.strictObject({
    conversationId: z.string().regex(/^projectconv_[0-9a-f]{12}$/),
    messageId: z.string().regex(/^msg_[0-9a-f]{12}$/),
    sequence: z.int().positive(),
    outcome: ProjectMailAdmissionOutcomeSchema
  })
)

export type ProjectMailRejectionReason = z.infer<typeof ProjectMailRejectionReasonSchema>
export type ProjectMailAdmissionOutcome = z.infer<typeof ProjectMailAdmissionOutcomeSchema>
export type ProjectMailAcknowledgment = z.infer<typeof ProjectMailAcknowledgmentSchema>
