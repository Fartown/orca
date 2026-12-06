import { createHash } from 'node:crypto'
import type { ProjectMailRejectionReason } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'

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
    reasonCode,
    id
  }: {
    to: string
    subject: string
    messageId: string
    rootMessageId: string
    reasonCode?: ProjectMailDeliveryNoticeReason
    id?: string
  }
) {
  return db.insertMessage({
    id,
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

export function projectMailRejectionReason(error: unknown): ProjectMailRejectionReason | undefined {
  if (!(error instanceof OrchestrationError)) {
    return undefined
  }
  switch (error.code) {
    case 'project_mail_unauthorized':
      return 'unauthorized'
    case 'project_mail_scope_changed':
    case 'project_not_found':
      return 'project_out_of_scope'
    case 'project_mail_recipient_gone':
      return 'recipient_gone'
    case 'project_mail_managed_worker':
      return 'managed_worker'
    case 'project_mail_delivery_failed':
      return 'delivery_failed'
    default:
      return undefined
  }
}

export function projectMailRejectionError(reason: ProjectMailRejectionReason): OrchestrationError {
  const code =
    reason === 'project_out_of_scope' ? 'project_mail_scope_changed' : `project_mail_${reason}`
  return new OrchestrationError(code, REJECTION_DETAILS[reason], { effectsApplied: false })
}

export async function withProjectMailRejectionNotice<T>(
  args: {
    runtime: Pick<OrcaRuntimeService, 'notifyMessageArrived'>
    db: OrchestrationDb
    to: string
    subject: string
    messageId: string
    rootMessageId: string
    assertCurrent: () => void
  },
  operation: () => Promise<T>
): Promise<T> {
  try {
    return await operation()
  } catch (error) {
    const reasonCode = projectMailRejectionReason(error)
    if (!reasonCode) {
      throw error
    }
    args.assertCurrent()
    const { db, to, subject, messageId, rootMessageId } = args
    const digest = createHash('sha256').update(`project-mail-rejection\0${messageId}`).digest('hex')
    const id = `msg_${digest.slice(0, 12)}`
    const notice = db.commitMailboxMutation(() =>
      db.getMessageById(id)
        ? undefined
        : insertProjectMailDeliveryNotice(db, {
            to,
            subject,
            messageId,
            rootMessageId,
            reasonCode,
            id
          })
    )
    if (notice) {
      args.runtime.notifyMessageArrived(notice.to_handle, notice.type)
    }
    throw error
  }
}
