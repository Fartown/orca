import type { ProjectMailRejectionReason } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'

type ProjectMailDeliveryNoticeReason = ProjectMailRejectionReason | 'delivery_unverified'

const REJECTION_DETAILS: Record<ProjectMailDeliveryNoticeReason, string> = {
  unauthorized: 'Project session sharing is no longer authorized.',
  project_out_of_scope: 'The sessions no longer share a project.',
  recipient_gone: 'The receiving session is no longer available.',
  managed_worker: 'The receiving session cannot receive project mail.',
  delivery_failed: 'The receiving Orca could not deliver this message.',
  delivery_unverified:
    'This message may have reached the receiving Orca. Check before sending it again.'
}

export function insertProjectMailDeliveryNotice(
  db: OrchestrationDb,
  {
    to,
    subject,
    messageId,
    rootMessageId,
    reasonCode
  }: {
    to: string
    subject: string
    messageId: string
    rootMessageId: string
    reasonCode?: ProjectMailDeliveryNoticeReason
  }
) {
  return db.insertMessage({
    from: 'Orca',
    to,
    subject: `Project mail delivery: ${subject}`,
    body: reasonCode
      ? REJECTION_DETAILS[reasonCode]
      : 'The receiving Orca has now confirmed delivery.',
    replyTo: messageId,
    threadId: rootMessageId,
    payload: JSON.stringify({ notice: { requestId: messageId, reasonCode } })
  })
}
