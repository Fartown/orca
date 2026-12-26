import { ProjectMailAcknowledgmentSchema } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import {
  PROJECT_CLIENT_REPLY_KIND,
  PROJECT_PEER_REPLY_KIND,
  ProjectMailReplySchema,
  type ProjectMailReply
} from '../../shared/cross-host-project-sessions/project-mail-reply'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { readProjectClientMailItem } from './project-client-mail-store'
import {
  originalBelongsToThread,
  projectReplyQueueSequence,
  readQueuedProjectPeerReply,
  readProjectReplyThread,
  requireSameProjectReplyThread,
  type ProjectReplyThread
} from './project-reply-thread'

export function enqueueProjectReply(
  db: OrchestrationDb,
  thread: ProjectReplyThread,
  original: MessageRow,
  messageId: string,
  reply: Pick<ProjectMailReply, 'body' | 'subject' | 'sender' | 'senderLabel'>,
  onAccepted?: () => void
) {
  const mail = ProjectMailReplySchema.parse({
    binding: thread.binding,
    replyTo: original.id,
    senderLabel: reply.senderLabel,
    subject: reply.subject,
    body: reply.body,
    sender: reply.sender
  })
  ProjectMailAcknowledgmentSchema.parse({
    conversationId: thread.conversationId,
    messageId,
    sequence: 2,
    outcome: { kind: 'stored' }
  })
  return db.messages.commitMessageMutation(() => {
    requireSameProjectReplyThread(readProjectReplyThread(db, thread.conversationId), thread)
    const current = db.inbox.getMessageById(original.id)
    if (
      !current ||
      !originalBelongsToThread(db, thread, current) ||
      messageId === original.id ||
      db.inbox.getMessageById(messageId) ||
      db.peerMail.getPeerMailMessage(messageId)
    ) {
      throw new OrchestrationError(
        'request_mismatch',
        'The message does not belong to this project reply.',
        {
          effectsApplied: false
        }
      )
    }
    const direction = thread.side === 'mini' ? 'to_home' : 'to_worker'
    const existingSequence = projectReplyQueueSequence(
      db,
      thread.conversationId,
      direction,
      messageId
    )
    if (existingSequence !== undefined) {
      const existing =
        thread.side === 'mini'
          ? readQueuedProjectPeerReply(db, thread, existingSequence)?.queued.mail
          : readProjectClientMailItem(db, thread.conversationId, existingSequence)?.item.mail
      const saved = ProjectMailReplySchema.safeParse(existing).data
      if (
        !saved ||
        saved.replyTo !== mail.replyTo ||
        saved.subject !== mail.subject ||
        saved.body !== mail.body
      ) {
        throw new OrchestrationError(
          'request_mismatch',
          'The project reply ID is already in use.',
          {
            effectsApplied: false
          }
        )
      }
      onAccepted?.()
      return
    }
    db.relayQueue.enqueueFederationRelay({
      dispatchId: thread.conversationId,
      direction,
      kind: thread.side === 'mini' ? PROJECT_PEER_REPLY_KIND : PROJECT_CLIENT_REPLY_KIND,
      messageId,
      payload: JSON.stringify({ mail, pairing: thread.pairing, mayHaveBeenDispatched: false })
    })
    db.inbox.markAsRead([original.id], { kind: 'reply' })
    onAccepted?.()
  })
}
