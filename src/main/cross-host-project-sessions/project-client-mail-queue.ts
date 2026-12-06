import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  type ProjectMailAcknowledgment,
  type ProjectMailAdmissionOutcome,
  type ProjectMailRejectionReason
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import {
  PROJECT_CLIENT_FIRST_MAIL_KIND,
  type ProjectMailBinding
} from '../../shared/cross-host-project-sessions/project-mail-binding'
import { PROJECT_CLIENT_REPLY_KIND } from '../../shared/cross-host-project-sessions/project-mail-reply'
import { REMOTE_RPC_MAX_CONTENT_BYTES } from '../../shared/remote-runtime/rpc/remote-rpc-content-budget'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import {
  readProjectClientMailItem,
  sameProjectMailPairing,
  writeProjectClientMailState,
  type ProjectClientMailQueueItem,
  type ProjectMailPairing
} from './project-client-mail-store'
import { insertProjectMailDeliveryNotice } from './project-mail-delivery-notice'

function pendingProjectClientMail(db: OrchestrationDb, fingerprint?: string) {
  const query = db.db.prepare(
    `SELECT i.dispatch_id, i.sequence
     FROM federation_relay_items i
     JOIN peer_mail_conversations c ON c.conversation_id = i.dispatch_id
     WHERE i.direction = 'to_worker' AND i.acked_at IS NULL AND i.kind IN (?, ?)
       AND c.conversation_id GLOB 'projectconv_*' AND c.role = 'home' AND c.environment_id IS NULL
       ${fingerprint === undefined ? '' : 'AND c.peer_fingerprint = ?'}
     ORDER BY i.created_at, i.dispatch_id, i.sequence`
  )
  return query.iterate(
    PROJECT_CLIENT_FIRST_MAIL_KIND,
    PROJECT_CLIENT_REPLY_KIND,
    ...(fingerprint === undefined ? [] : [fingerprint])
  )
}

type ProjectClientMailSelection = {
  pairing: ProjectMailPairing
  admits: (binding: ProjectMailBinding) => boolean
  limit: number
  holdBack?: ReadonlySet<string>
  offset?: number
}

function selectProjectClientMailBatch(
  db: OrchestrationDb,
  args: ProjectClientMailSelection
): ProjectClientMailQueueItem[] {
  const limit = Math.min(args.limit, PROJECT_MAIL_ACK_MAX_ITEMS)
  if (limit <= 0) {
    return []
  }
  const batch: ProjectClientMailQueueItem[] = []
  let remainingOffset = args.offset ?? 0
  for (const candidate of pendingProjectClientMail(db, args.pairing.fingerprint)) {
    const conversationId = String(candidate.dispatch_id)
    if (args.holdBack?.has(conversationId)) {
      continue
    }
    const queued = readProjectClientMailItem(db, conversationId, Number(candidate.sequence))
    if (
      queued &&
      !queued.item.settlement &&
      sameProjectMailPairing(queued.item.pairing, args.pairing) &&
      args.admits(queued.item.mail.binding)
    ) {
      if (remainingOffset > 0) {
        remainingOffset -= 1
        continue
      }
      batch.push(queued)
      if (batch.length >= limit) {
        break
      }
    }
  }
  return batch
}

export function readProjectClientMailBatchBindings(
  db: OrchestrationDb,
  args: ProjectClientMailSelection
): ProjectMailBinding[] {
  return selectProjectClientMailBatch(db, args).map(({ item }) => item.mail.binding)
}

// Leave room for the snapshot and legacy items when both use the same pull reply.
const PROJECT_MAIL_PULL_CONTENT_BYTES = Math.floor(REMOTE_RPC_MAX_CONTENT_BYTES / 2)

function projectClientMailWireItem({ row, item }: ProjectClientMailQueueItem) {
  return {
    conversationId: row.dispatch_id,
    messageId: row.message_id,
    sequence: row.sequence,
    kind: row.kind,
    payload: JSON.stringify(item.mail)
  }
}

/** The caller holds current project-listener admission through this synchronous SQLite commit. */
export function takeProjectClientMailBatch(
  db: OrchestrationDb,
  args: ProjectClientMailSelection,
  validateWorkspace: (binding: ProjectMailBinding) => boolean = () => true
) {
  return db.commitMailboxMutation(() => {
    const items: ReturnType<typeof projectClientMailWireItem>[] = []
    let remainingBytes = PROJECT_MAIL_PULL_CONTENT_BYTES
    for (const queued of selectProjectClientMailBatch(db, args)) {
      const { row, item } = queued
      if (!validateWorkspace(item.mail.binding)) {
        continue
      }
      const wire = projectClientMailWireItem(queued)
      remainingBytes -= Buffer.byteLength(JSON.stringify(wire), 'utf8') + 1
      if (remainingBytes < 0) {
        break
      }
      if (item.mayHaveBeenDispatched !== true) {
        writeProjectClientMailState(db, row, { ...item, mayHaveBeenDispatched: true })
      }
      items.push(wire)
    }
    return items
  })
}

function insertProjectMailNotice(
  db: OrchestrationDb,
  { row, item }: ProjectClientMailQueueItem,
  reasonCode?: ProjectMailRejectionReason | 'delivery_unverified'
): MessageRow {
  return insertProjectMailDeliveryNotice(db, {
    to: item.mail.binding.dbox.address,
    subject: item.mail.subject,
    messageId: row.message_id,
    rootMessageId: item.mail.binding.rootMessageId,
    reasonCode
  })
}

function sameAdmissionOutcome(
  settled: ProjectMailAdmissionOutcome,
  receipt: ProjectMailAdmissionOutcome
): boolean {
  return settled.kind === 'stored'
    ? receipt.kind === 'stored'
    : receipt.kind === 'rejected' && settled.reason === receipt.reason
}

/** Terminal receipts are independent of a live directory or grant, and cannot confirm an unsent item. */
export function acknowledgeProjectClientMail(
  db: OrchestrationDb,
  pairing: ProjectMailPairing,
  acknowledgments: readonly ProjectMailAcknowledgment[]
): { acknowledgments: ProjectMailAcknowledgment[]; notices: MessageRow[] } {
  return db.commitMailboxMutation(() => {
    const confirmed: ProjectMailAcknowledgment[] = []
    const notices: MessageRow[] = []
    for (const receipt of acknowledgments) {
      const queued = readProjectClientMailItem(db, receipt.conversationId, receipt.sequence)
      if (
        !queued ||
        queued.row.message_id !== receipt.messageId ||
        !sameProjectMailPairing(queued.item.pairing, pairing) ||
        queued.item.mayHaveBeenDispatched === false
      ) {
        continue
      }
      const { settlement } = queued.item
      if (settlement?.kind === 'acknowledged') {
        if (sameAdmissionOutcome(settlement.outcome, receipt.outcome)) {
          confirmed.push(receipt)
        }
        continue
      }
      if (settlement?.kind === 'revoked' && settlement.reasonCode === 'unauthorized') {
        continue
      }
      writeProjectClientMailState(db, queued.row, {
        ...queued.item,
        settlement: { kind: 'acknowledged', outcome: receipt.outcome }
      })
      if (receipt.outcome.kind === 'rejected' || settlement?.kind === 'revoked') {
        notices.push(
          insertProjectMailNotice(
            db,
            queued,
            receipt.outcome.kind === 'rejected' ? receipt.outcome.reason : undefined
          )
        )
      }
      confirmed.push(receipt)
    }
    return { acknowledgments: confirmed, notices }
  })
}

function settlePendingProjectClientMail(
  db: OrchestrationDb,
  matches: (binding: ProjectMailBinding, pairing: ProjectMailPairing) => boolean,
  fingerprint?: string,
  unsentReason: 'unauthorized' | 'project_out_of_scope' = 'unauthorized'
): MessageRow[] {
  return db.commitMailboxMutation(() => {
    const notices: MessageRow[] = []
    const candidates = Array.from(pendingProjectClientMail(db, fingerprint))
    for (const candidate of candidates) {
      const queued = readProjectClientMailItem(
        db,
        String(candidate.dispatch_id),
        Number(candidate.sequence)
      )
      if (
        !queued ||
        queued.item.settlement ||
        !matches(queued.item.mail.binding, queued.item.pairing)
      ) {
        continue
      }
      const { row, item } = queued
      const reasonCode = item.mayHaveBeenDispatched === false ? unsentReason : 'delivery_unverified'
      writeProjectClientMailState(db, row, { ...item, settlement: { kind: 'revoked', reasonCode } })
      notices.push(insertProjectMailNotice(db, queued, reasonCode))
    }
    return notices
  })
}

export function settleProjectClientMailOutsideCatalog(
  db: OrchestrationDb,
  pairing: ProjectMailPairing,
  dboxMembers: ReadonlySet<string>
): MessageRow[] {
  return settlePendingProjectClientMail(
    db,
    (binding, queuedPairing) =>
      sameProjectMailPairing(queuedPairing, pairing) && !dboxMembers.has(binding.dbox.memberRef),
    pairing.fingerprint,
    'project_out_of_scope'
  )
}

export function settleRevokedProjectClientMail(
  db: OrchestrationDb,
  pairing: ProjectMailPairing,
  revokedThrough: number
): MessageRow[] {
  return settlePendingProjectClientMail(
    db,
    (binding, queuedPairing) =>
      binding.grantRevision <= revokedThrough && sameProjectMailPairing(queuedPairing, pairing),
    pairing.fingerprint
  )
}

export function settleRemovedProjectClientMail(
  db: OrchestrationDb,
  isPairingRemoved: (pairing: ProjectMailPairing) => boolean
): MessageRow[] {
  return settlePendingProjectClientMail(db, (_binding, pairing) => isPairingRemoved(pairing))
}
