import { createHash } from 'node:crypto'
import * as z from 'zod'
import {
  PROJECT_CLIENT_MAIL_RECEIPT_KIND,
  PROJECT_MAIL_ACK_MAX_ITEMS,
  ProjectMailAcknowledgmentSchema,
  ProjectMailAdmissionOutcomeSchema,
  type ProjectMailAcknowledgment,
  type ProjectMailAdmissionOutcome
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'

const INBOUND_DIRECTION = 'to_worker'

export const ProjectClientMailPairingSchema = lazyZodSchema(() =>
  z.strictObject({
    environmentId: z.string().min(1),
    serverFingerprint: z.string().min(1),
    pairingFingerprint: z.string().min(1),
    pairingRevision: z.int().nonnegative()
  })
)

const ProjectClientMailReceiptSchema = lazyZodSchema(() =>
  z.strictObject({
    pairing: ProjectClientMailPairingSchema,
    payloadDigest: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    outcome: ProjectMailAdmissionOutcomeSchema
  })
)

export type ProjectClientMailPairing = z.infer<typeof ProjectClientMailPairingSchema>
export type ProjectClientMailItem = Omit<ProjectMailAcknowledgment, 'outcome'> & {
  kind?: string
  payload: string
}
function parseJson(payload: string): unknown {
  try {
    return JSON.parse(payload)
  } catch {
    return undefined
  }
}

function payloadDigest(payload: string): string {
  return createHash('sha256').update(payload).digest('base64url')
}

export function sameProjectClientMailPairing(
  left: ProjectClientMailPairing,
  right: ProjectClientMailPairing
): boolean {
  return (
    left.environmentId === right.environmentId &&
    left.serverFingerprint === right.serverFingerprint &&
    left.pairingFingerprint === right.pairingFingerprint &&
    left.pairingRevision === right.pairingRevision
  )
}

function sameOutcome(
  left: ProjectMailAdmissionOutcome,
  right: ProjectMailAdmissionOutcome
): boolean {
  return (
    left.kind === right.kind &&
    (left.kind === 'stored' || (right.kind === 'rejected' && left.reason === right.reason))
  )
}

export function readProjectClientMailReceipt(
  db: OrchestrationDb,
  conversationId: string,
  sequence: number
) {
  const row = db.relayItems.getFederationRelayItem(conversationId, INBOUND_DIRECTION, sequence)
  if (row?.kind !== PROJECT_CLIENT_MAIL_RECEIPT_KIND) {
    return undefined
  }
  const receipt = ProjectClientMailReceiptSchema.safeParse(parseJson(row.payload)).data
  const conversation = db.peerMail.getPeerMailConversation(conversationId)
  if (
    !receipt ||
    conversation?.role !== 'home' ||
    conversation.environment_id !== null ||
    conversation.local_pane_key !== null ||
    conversation.peer_fingerprint !== receipt.pairing.pairingFingerprint
  ) {
    return undefined
  }
  const acknowledgment = ProjectMailAcknowledgmentSchema.safeParse({
    conversationId,
    messageId: row.message_id,
    sequence,
    outcome: receipt.outcome
  }).data
  return acknowledgment && { row, receipt, acknowledgment }
}

export function replayProjectClientMail(
  db: OrchestrationDb,
  item: ProjectClientMailItem,
  pairing: ProjectClientMailPairing
): ProjectMailAcknowledgment | undefined {
  const { conversationId, messageId, sequence } = item
  const existing = readProjectClientMailReceipt(db, conversationId, sequence)
  if (!existing) {
    return undefined
  }
  if (
    existing.acknowledgment.messageId !== messageId ||
    !sameProjectClientMailPairing(existing.receipt.pairing, pairing) ||
    existing.receipt.payloadDigest !== payloadDigest(item.payload)
  ) {
    throw new OrchestrationError(
      'request_mismatch',
      'The original project mail belongs to a different delivery.',
      { effectsApplied: false }
    )
  }
  return existing.acknowledgment
}

/** The receipt owns the sender's sequence, including holes where the sender settled an earlier item. */
export function recordProjectClientMailReceipt(
  db: OrchestrationDb,
  item: ProjectClientMailItem,
  pairing: ProjectClientMailPairing,
  outcome: ProjectMailAdmissionOutcome
): ProjectMailAcknowledgment {
  const { conversationId, messageId, sequence } = item
  const payload = JSON.stringify(
    ProjectClientMailReceiptSchema.parse({
      pairing,
      payloadDigest: payloadDigest(item.payload),
      outcome
    })
  )
  db.db
    .prepare(
      `INSERT INTO federation_relay_items
         (dispatch_id, direction, sequence, message_id, kind, payload, byte_count)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      conversationId,
      INBOUND_DIRECTION,
      sequence,
      messageId,
      PROJECT_CLIENT_MAIL_RECEIPT_KIND,
      payload,
      Buffer.byteLength(payload, 'utf8')
    )
  return { conversationId, messageId, sequence, outcome }
}

export function pendingProjectClientMailAcknowledgments(
  db: OrchestrationDb,
  pairing: ProjectClientMailPairing
): ProjectMailAcknowledgment[] {
  const keys = db.db
    .prepare(
      `SELECT i.dispatch_id, i.sequence FROM federation_relay_items i
       JOIN peer_mail_conversations c ON c.conversation_id = i.dispatch_id
       WHERE i.direction = ? AND i.kind = ? AND i.acked_at IS NULL
         AND c.role = 'home' AND c.environment_id IS NULL AND c.local_pane_key IS NULL
         AND c.peer_fingerprint = ? AND CASE WHEN json_valid(i.payload) THEN
           json_extract(i.payload, '$.pairing.environmentId') = ? AND
           json_extract(i.payload, '$.pairing.serverFingerprint') = ? AND
           json_extract(i.payload, '$.pairing.pairingRevision') = ?
         END ORDER BY i.created_at, i.dispatch_id, i.sequence LIMIT ?`
    )
    .all(
      INBOUND_DIRECTION,
      PROJECT_CLIENT_MAIL_RECEIPT_KIND,
      pairing.pairingFingerprint,
      pairing.environmentId,
      pairing.serverFingerprint,
      pairing.pairingRevision,
      PROJECT_MAIL_ACK_MAX_ITEMS
    )
  const parsed = z.array(z.object({ dispatch_id: z.string(), sequence: z.number() })).parse(keys)
  return parsed.flatMap(({ dispatch_id, sequence }) => {
    const found = readProjectClientMailReceipt(db, dispatch_id, sequence)
    return found && sameProjectClientMailPairing(found.receipt.pairing, pairing)
      ? [found.acknowledgment]
      : []
  })
}

export function confirmProjectClientMailAcknowledgments(
  db: OrchestrationDb,
  pairing: ProjectClientMailPairing,
  confirmed: readonly ProjectMailAcknowledgment[]
): void {
  db.messages.commitMessageMutation(() => {
    const mark = db.db.prepare(
      `UPDATE federation_relay_items SET acked_at = datetime('now')
       WHERE dispatch_id = ? AND direction = ? AND sequence = ?
         AND message_id = ? AND kind = ? AND acked_at IS NULL`
    )
    for (const { conversationId, sequence, messageId, outcome } of confirmed) {
      const found = readProjectClientMailReceipt(db, conversationId, sequence)
      if (
        found?.row.acked_at === null &&
        found.acknowledgment.messageId === messageId &&
        sameProjectClientMailPairing(found.receipt.pairing, pairing) &&
        sameOutcome(found.receipt.outcome, outcome)
      ) {
        mark.run(
          conversationId,
          INBOUND_DIRECTION,
          sequence,
          messageId,
          PROJECT_CLIENT_MAIL_RECEIPT_KIND
        )
      }
    }
  })
}
