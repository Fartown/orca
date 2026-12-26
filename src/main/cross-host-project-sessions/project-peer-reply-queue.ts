import {
  PROJECT_PEER_REPLY_KIND,
  PROJECT_PEER_REPLY_MAX_BYTES
} from '../../shared/cross-host-project-sessions/project-mail-reply'
import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  ProjectMailAcknowledgmentSchema,
  type ProjectMailAcknowledgment,
  type ProjectMailRejectionReason
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { insertProjectMailDeliveryNotice } from './project-mail-delivery-notice'
import {
  projectReplyRootWasRemoved,
  readProjectPeerReplyQueueItem,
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

type QueueItem = NonNullable<ReturnType<typeof readProjectPeerReplyQueueItem>>

function pendingProjectPeerReplies(db: OrchestrationDb, pairing?: ProjectClientMailPairing) {
  return db.db
    .prepare(
      `SELECT i.dispatch_id, i.sequence FROM federation_relay_items i
         JOIN peer_mail_conversations c ON c.conversation_id = i.dispatch_id
         WHERE i.direction = 'to_home' AND i.kind = ? AND i.acked_at IS NULL
           AND c.role = 'home' AND c.environment_id IS NULL AND c.local_pane_key IS NULL
           AND json_valid(i.payload)
           ${
             pairing
               ? `AND c.peer_fingerprint = ? AND CASE WHEN json_valid(i.payload) THEN
             json_extract(i.payload, '$.pairing.environmentId') = ? AND
             json_extract(i.payload, '$.pairing.serverFingerprint') = ? AND
             json_extract(i.payload, '$.pairing.pairingRevision') = ?
           END`
               : ''
           }
         ORDER BY COALESCE(json_extract(i.payload, '$.attempts'),
                           json_extract(i.payload, '$.mayHaveBeenDispatched'), 0),
                  i.created_at, i.dispatch_id, i.sequence`
    )
    .iterate(
      PROJECT_PEER_REPLY_KIND,
      ...(pairing
        ? [
            pairing.pairingFingerprint,
            pairing.environmentId,
            pairing.serverFingerprint,
            pairing.pairingRevision
          ]
        : [])
    )
}

function writeProjectPeerReply(
  db: OrchestrationDb,
  { row }: QueueItem,
  queued: QueueItem['queued']
): void {
  const payload = JSON.stringify(queued)
  db.db
    .prepare(
      `UPDATE federation_relay_items
       SET payload = ?, byte_count = ?,
           acked_at = CASE WHEN ? THEN COALESCE(acked_at, datetime('now')) ELSE acked_at END
       WHERE dispatch_id = ? AND direction = 'to_home' AND sequence = ? AND message_id = ? AND kind = ?`
    )
    .run(
      payload,
      Buffer.byteLength(payload, 'utf8'),
      queued.localSettlement || queued.outcome ? 1 : 0,
      row.dispatch_id,
      row.sequence,
      row.message_id,
      PROJECT_PEER_REPLY_KIND
    )
}

function insertReplyNotice(
  db: OrchestrationDb,
  found: QueueItem,
  reasonCode?: QueueItem['queued']['localSettlement']
) {
  return insertProjectMailDeliveryNotice(db, {
    to: found.queued.mail.binding.mini.address,
    subject: found.queued.mail.subject,
    messageId: found.row.message_id,
    rootMessageId: found.queued.mail.binding.rootMessageId,
    reasonCode
  })
}

function settlePendingProjectPeerReplies(
  db: OrchestrationDb,
  pairing: ProjectClientMailPairing | undefined,
  verdict: (found: QueueItem) => ProjectMailRejectionReason | undefined
): MessageRow[] {
  return db.messages.commitMessageMutation(() => {
    const notices: MessageRow[] = []
    for (const { dispatch_id, sequence } of Array.from(pendingProjectPeerReplies(db, pairing))) {
      const found = readProjectPeerReplyQueueItem(db, String(dispatch_id), Number(sequence))
      if (!found || (pairing && !sameProjectClientMailPairing(found.queued.pairing, pairing))) {
        continue
      }
      const { queued } = found
      const reason = verdict(found)
      if (reason) {
        const localSettlement = queued.mayHaveBeenDispatched ? 'delivery_unverified' : reason
        writeProjectPeerReply(db, found, { ...queued, localSettlement })
        notices.push(insertReplyNotice(db, found, localSettlement))
      }
    }
    return notices
  })
}

export function settleProjectPeerReplies(
  db: OrchestrationDb,
  pairing: ProjectClientMailPairing,
  verdict: (binding: ProjectMailBinding) => ProjectMailRejectionReason | undefined
): MessageRow[] {
  return settlePendingProjectPeerReplies(
    db,
    pairing,
    (found) =>
      verdict(found.queued.mail.binding) ??
      (projectReplyRootWasRemoved(db, found) ||
      Buffer.byteLength(JSON.stringify(found.queued.mail), 'utf8') > PROJECT_PEER_REPLY_MAX_BYTES
        ? 'delivery_failed'
        : undefined)
  )
}

export function settleProjectPeerRepliesWithoutRoots(db: OrchestrationDb): void {
  settlePendingProjectPeerReplies(db, undefined, (found) =>
    projectReplyRootWasRemoved(db, found) ? 'delivery_failed' : undefined
  )
}

export function readProjectPeerReplyBatch(
  db: OrchestrationDb,
  args: { pairing: ProjectClientMailPairing; admits: (binding: ProjectMailBinding) => boolean }
) {
  const batch: ProjectPeerReply[] = []
  for (const { dispatch_id, sequence } of pendingProjectPeerReplies(db, args.pairing)) {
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

function readSelectedProjectPeerReply(db: OrchestrationDb, { thread, item }: ProjectPeerReply) {
  const found = readQueuedProjectPeerReply(db, thread, item.sequence)
  return found?.row.acked_at === null &&
    found.row.message_id === item.messageId &&
    JSON.stringify(found.queued.mail) === item.payload
    ? found
    : undefined
}

// A temporary failure moves behind equally old work next time, including after a restart.
function nextProjectPeerReplyAttempt({ queued }: QueueItem): number {
  return Math.min(
    (queued.attempts ?? Number(queued.mayHaveBeenDispatched)) + 1,
    Number.MAX_SAFE_INTEGER
  )
}

export function deferProjectPeerReplyBatch(
  db: OrchestrationDb,
  temporary: ProjectPeerReply[]
): void {
  if (!temporary.length) {
    return
  }
  db.messages.commitMessageMutation(() => {
    for (const selected of temporary) {
      const found = readSelectedProjectPeerReply(db, selected)
      if (found) {
        writeProjectPeerReply(db, found, {
          ...found.queued,
          attempts: nextProjectPeerReplyAttempt(found)
        })
      }
    }
  })
}

export function takeProjectPeerReplyBatch(
  db: OrchestrationDb,
  args: Parameters<typeof readProjectPeerReplyBatch>[1],
  selected?: ProjectPeerReply[]
) {
  return db.messages.commitMessageMutation(() => {
    const batch = selected ?? readProjectPeerReplyBatch(db, args)
    for (const selectedReply of batch) {
      const { thread } = selectedReply
      requireSameProjectReplyThread(readProjectReplyThread(db, thread.conversationId), thread)
      const found = readSelectedProjectPeerReply(db, selectedReply)
      if (
        !found ||
        !sameProjectClientMailPairing(args.pairing, thread.pairing) ||
        !args.admits(thread.binding)
      ) {
        throw new OrchestrationError(
          'request_mismatch',
          'The queued project reply changed before dispatch.'
        )
      }
      writeProjectPeerReply(db, found, {
        ...found.queued,
        mayHaveBeenDispatched: true,
        attempts: nextProjectPeerReplyAttempt(found)
      })
    }
    return batch
  })
}

export function acknowledgeProjectPeerReply(
  db: OrchestrationDb,
  thread: Extract<ProjectReplyThread, { side: 'mini' }>,
  pairing: ProjectClientMailPairing,
  sent: ProjectPeerReply['item'],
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
  const acknowledged = db.messages.commitMessageMutation(() => {
    const found = readQueuedProjectPeerReply(db, thread, ack.sequence)
    if (
      found?.row.message_id !== ack.messageId ||
      !found.queued.mayHaveBeenDispatched ||
      JSON.stringify(found.queued.mail) !== sent.payload
    ) {
      return false
    }
    const prior = found.queued.outcome
    if (prior) {
      return (
        prior.kind === ack.outcome.kind &&
        (prior.kind === 'stored' ||
          (ack.outcome.kind === 'rejected' && prior.reason === ack.outcome.reason))
      )
    }
    if (found.row.acked_at !== null && !found.queued.localSettlement) {
      return false
    }
    writeProjectPeerReply(db, found, { ...found.queued, outcome: ack.outcome })
    if (ack.outcome.kind === 'rejected' || found.queued.localSettlement) {
      notice = insertReplyNotice(
        db,
        found,
        ack.outcome.kind === 'rejected' ? ack.outcome.reason : undefined
      )
    }
    return true
  })
  if (notice) {
    onNotice?.(notice)
  }
  return acknowledged
}
