import * as z from 'zod'
import { PeerMailSender } from '../rpc-contract/orchestration/orchestration-peer-mail-params'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { ProjectMailBindingSchema, type ProjectMailBinding } from './project-mail-binding'

export const PROJECT_CLIENT_REPLY_KIND = 'project_client_reply'
export const PROJECT_PEER_REPLY_KIND = 'project_peer_reply'
export const PROJECT_RETURN_MAIL_RECEIPT_KIND = 'project_return_receipt'
export const PROJECT_PEER_REPLY_MAX_BYTES = 64 * 1024

export const ProjectMailReplySchema = lazyZodSchema(() =>
  z.strictObject({
    binding: ProjectMailBindingSchema,
    replyTo: z.string().regex(/^msg_[0-9a-f]{12}$/),
    senderLabel: z.string().min(1),
    subject: z.string().min(1),
    body: z.string().min(1),
    sender: PeerMailSender
  })
)

export type ProjectMailReply = z.infer<typeof ProjectMailReplySchema>

export function sameProjectMailBinding(
  left: ProjectMailBinding,
  right: ProjectMailBinding
): boolean {
  return (
    left.collabScope === right.collabScope &&
    left.grantRevision === right.grantRevision &&
    left.rootMessageId === right.rootMessageId &&
    left.dbox.memberRef === right.dbox.memberRef &&
    left.dbox.address === right.dbox.address &&
    left.dbox.orcaSessionId === right.dbox.orcaSessionId &&
    left.mini.memberRef === right.mini.memberRef &&
    left.mini.address === right.mini.address &&
    left.mini.orcaSessionId === right.mini.orcaSessionId
  )
}
