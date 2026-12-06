import { PROJECT_PEER_REPLY_KIND } from '../../shared/cross-host-project-sessions/project-mail-reply'
import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  ProjectMailAcknowledgmentSchema,
  type ProjectMailAcknowledgment
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { insertProjectMailDeliveryNotice } from './project-mail-delivery-notice'
import {
  readProjectReplyThread,
  readQueuedProjectPeerReply,
  requireSameProjectReplyThread,
  type ProjectReplyThread
} from './project-reply-thread'
import {
  sameProjectClientMailPairing,
  type ProjectClientMailPairing
} from './project-client-mail-receipts'

type ProjectPeerReply = {
  thread: Extract<ProjectReplyThread, { side: 'mini' }>
  item: Pick<ProjectMailAcknowledgment, 'conversationId' | 'messageId' | 'sequence'> & {
    kind: typeof PROJECT_PEER_REPLY_KIND
    payload: string
  }
}

export function readProjectPeerReplyBatch(
  db: OrchestrationDb,
  args: { pairing: ProjectClientMailPairing; admits: (binding: ProjectMailBinding) => boolean }
) {
  const candidates = db.db
    .prepare(
      `SELECT i.dispatch_id, i.sequence FROM federation_relay_items i
         JOIN peer_mail_conversations c ON c.conversation_id = i.dispatch_id
         WHERE i.direction = 'to_home' AND i.kind = ? AND i.acked_at IS NULL
           AND c.role = 'home' AND c.environment_id IS NULL AND c.local_pane_key IS NULL
           AND c.peer_fingerprint = ? AND CASE WHEN json_valid(i.payload) THEN
             json_extract(i.payload, '$.pairing.environmentId') = ? AND
             json_extract(i.payload, '$.pairing.pairingRevision') = ?
           END
         ORDER BY i.created_at, i.dispatch_id, i.sequence`
    )
    .iterate(
      PROJECT_PEER_REPLY_KIND,
      args.pairing.pairingFingerprint,
      args.pairing.environmentId,
      args.pairing.pairingRevision
    )
  const batch: ProjectPeerReply[] = []
  for (const { dispatch_id, sequence } of candidates) {
    const thread = readProjectReplyThread(db, String(dispatch_id))
    if (
      thread?.side !== 'mini' ||
      !sameProjectClientMailPairing(args.pairing, thread.pairing) ||
      !args.admits(thread.binding)
    ) {
      continue
    }
    const found = readQueuedProjectPeerReply(db, thread, Number(sequence))
    if (!found) {
      continue
    }
    batch.push({
      thread,
      item: {
        conversationId: thread.conversationId,
        messageId: found.row.message_id,
        sequence: found.row.sequence,
        kind: PROJECT_PEER_REPLY_KIND,
        payload: JSON.stringify(found.queued.mail)
      }
    })
    if (batch.length >= PROJECT_MAIL_ACK_MAX_ITEMS) {
      break
    }
  }
  return batch
}

export function takeProjectPeerReplyBatch(
  db: OrchestrationDb,
  args: Parameters<typeof readProjectPeerReplyBatch>[1],
  selected?: ProjectPeerReply[]
) {
  return db.commitMailboxMutation(() => {
    const batch = selected ?? readProjectPeerReplyBatch(db, args)
    for (const { thread, item } of batch) {
      requireSameProjectReplyThread(readProjectReplyThread(db, thread.conversationId), thread)
      const found = readQueuedProjectPeerReply(db, thread, item.sequence)
      if (
        !found ||
        found.row.acked_at !== null ||
        found.row.message_id !== item.messageId ||
        JSON.stringify(found.queued.mail) !== item.payload ||
        !sameProjectClientMailPairing(args.pairing, thread.pairing) ||
        !args.admits(thread.binding)
      ) {
        throw new OrchestrationError(
          'request_mismatch',
          'The queued project reply changed before dispatch.'
        )
      }
      if (!found.queued.mayHaveBeenDispatched) {
        const payload = JSON.stringify({ ...found.queued, mayHaveBeenDispatched: true })
        db.db
          .prepare(
            `UPDATE federation_relay_items SET payload = ?, byte_count = ?
           WHERE dispatch_id = ? AND direction = 'to_home' AND sequence = ?`
          )
          .run(payload, Buffer.byteLength(payload, 'utf8'), thread.conversationId, item.sequence)
      }
    }
    return batch
  })
}

export function acknowledgeProjectPeerReply(
  db: OrchestrationDb,
  thread: Extract<ProjectReplyThread, { side: 'mini' }>,
  pairing: ProjectClientMailPairing,
  sent: Pick<ProjectMailAcknowledgment, 'conversationId' | 'messageId' | 'sequence'>,
  acknowledgment: unknown,
  onNotice?: (notice: MessageRow) => void
): boolean {
  const ack = ProjectMailAcknowledgmentSchema.safeParse(acknowledgment).data
  if (
    !ack ||
    !sameProjectClientMailPairing(thread.pairing, pairing) ||
    ack.conversationId !== sent.conversationId ||
    ack.conversationId !== thread.conversationId ||
    ack.messageId !== sent.messageId ||
    ack.sequence !== sent.sequence
  ) {
    return false
  }
  let notice: MessageRow | undefined
  const acknowledged = db.commitMailboxMutation(() => {
    const found = readQueuedProjectPeerReply(db, thread, ack.sequence)
    if (found?.row.message_id !== ack.messageId || !found.queued.mayHaveBeenDispatched) {
      return false
    }
    if (found.row.acked_at !== null) {
      const prior = found.queued.outcome
      return (
        prior?.kind === ack.outcome.kind &&
        (prior.kind === 'stored' ||
          (ack.outcome.kind === 'rejected' && prior.reason === ack.outcome.reason))
      )
    }
    const payload = JSON.stringify({ ...found.queued, outcome: ack.outcome })
    db.db
      .prepare(
        `UPDATE federation_relay_items SET acked_at = datetime('now'), payload = ?, byte_count = ?
       WHERE dispatch_id = ? AND direction = 'to_home' AND sequence = ? AND message_id = ?`
      )
      .run(
        payload,
        Buffer.byteLength(payload, 'utf8'),
        ack.conversationId,
        ack.sequence,
        ack.messageId
      )
    if (ack.outcome.kind === 'rejected') {
      notice = insertProjectMailDeliveryNotice(db, {
        to: thread.binding.mini.address,
        subject: found.queued.mail.subject,
        messageId: ack.messageId,
        rootMessageId: thread.binding.rootMessageId,
        reasonCode: ack.outcome.reason
      })
    }
    return true
  })
  if (notice) {
    onNotice?.(notice)
  }
  return acknowledged
}
