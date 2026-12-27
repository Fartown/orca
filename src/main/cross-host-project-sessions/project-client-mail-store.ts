import * as z from 'zod'
import { ProjectMailAdmissionOutcomeSchema } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import {
  PROJECT_CLIENT_FIRST_MAIL_KIND,
  ProjectMailBindingSchema,
  projectMailConversationId
} from '../../shared/cross-host-project-sessions/project-mail-binding'
import {
  PROJECT_CLIENT_REPLY_KIND,
  ProjectMailReplySchema,
  sameProjectMailBinding
} from '../../shared/cross-host-project-sessions/project-mail-reply'
import {
  PeerMailMessageType,
  PeerMailSender
} from '../../shared/rpc-contract/orchestration/orchestration-peer-mail-params'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { FederationRelayItemRow } from '../runtime/orchestration/db/orchestration-records'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'

export const ProjectClientFirstMailSchema = lazyZodSchema(() =>
  z.strictObject({
    binding: ProjectMailBindingSchema,
    senderLabel: z.string().min(1),
    subject: z.string().min(1),
    body: z.string().optional(),
    type: PeerMailMessageType,
    priority: z.enum(['normal', 'high', 'urgent']).optional(),
    sender: PeerMailSender
  })
)

const PROJECT_FIRST_MAIL_SEQUENCE = 1

export const ProjectMailPairingSchema = lazyZodSchema(() =>
  z.strictObject({
    deviceId: z.string().min(1).max(256),
    fingerprint: z.string().min(1).max(256),
    installationId: z.string().min(1).max(256)
  })
)

const ProjectClientMailSettlementSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('revoked'),
      reasonCode: z.enum([
        'unauthorized',
        'delivery_unverified',
        'project_out_of_scope',
        'recipient_gone',
        'managed_worker'
      ]),
      closedReason: z
        .enum(['unauthorized', 'project_out_of_scope', 'recipient_gone', 'managed_worker'])
        .optional()
    }),
    z.strictObject({
      kind: z.literal('acknowledged'),
      outcome: ProjectMailAdmissionOutcomeSchema
    })
  ])
)

const ProjectClientMailStateSchema = lazyZodSchema(() =>
  z.strictObject({
    pairing: ProjectMailPairingSchema,
    mayHaveBeenDispatched: z.boolean().optional(),
    settlement: ProjectClientMailSettlementSchema.optional()
  })
)

const ProjectFirstMailRootSchema = lazyZodSchema(() =>
  ProjectClientMailStateSchema.extend({ mail: ProjectClientFirstMailSchema })
)
const ProjectClientReplyStateSchema = lazyZodSchema(() =>
  ProjectClientMailStateSchema.extend({ mail: ProjectMailReplySchema })
)

export type ProjectClientFirstMail = z.infer<typeof ProjectClientFirstMailSchema>
export type ProjectMailPairing = z.infer<typeof ProjectMailPairingSchema>
export type ProjectClientMailSettlement = z.infer<typeof ProjectClientMailSettlementSchema>

function parseItem<T>(schema: z.ZodType<T>, payload: string): T | undefined {
  try {
    return schema.safeParse(JSON.parse(payload)).data
  } catch {
    return undefined
  }
}

export function readProjectClientFirstMail(db: OrchestrationDb, conversationId: string) {
  const conversation = db.peerMail.getPeerMailConversation(conversationId)
  if (conversation?.role !== 'home' || conversation.environment_id !== null) {
    return undefined
  }
  const row = db.relayItems.getFederationRelayItem(
    conversationId,
    'to_worker',
    PROJECT_FIRST_MAIL_SEQUENCE
  )
  const root =
    row?.kind === PROJECT_CLIENT_FIRST_MAIL_KIND
      ? parseItem(ProjectFirstMailRootSchema, row.payload)
      : undefined
  return row &&
    root &&
    row.message_id === root.mail.binding.rootMessageId &&
    conversationId === projectMailConversationId(root.mail.binding.rootMessageId) &&
    conversation.peer_fingerprint === root.pairing.fingerprint &&
    conversation.local_party === root.mail.binding.dbox.address &&
    conversation.local_pane_key === null
    ? { row, root }
    : undefined
}

export function sameProjectMailPairing(
  left: ProjectMailPairing,
  right: ProjectMailPairing
): boolean {
  return (
    left.deviceId === right.deviceId &&
    left.fingerprint === right.fingerprint &&
    left.installationId === right.installationId
  )
}

export function readProjectClientMailItem(
  db: OrchestrationDb,
  conversationId: string,
  sequence: number
) {
  const first = readProjectClientFirstMail(db, conversationId)
  if (!first) {
    return undefined
  }
  if (sequence === PROJECT_FIRST_MAIL_SEQUENCE) {
    return { row: first.row, item: first.root }
  }
  const row = db.relayItems.getFederationRelayItem(conversationId, 'to_worker', sequence)
  const item =
    row?.kind === PROJECT_CLIENT_REPLY_KIND
      ? parseItem(ProjectClientReplyStateSchema, row.payload)
      : undefined
  return row &&
    item &&
    sameProjectMailBinding(first.root.mail.binding, item.mail.binding) &&
    sameProjectMailPairing(first.root.pairing, item.pairing)
    ? { row, item }
    : undefined
}

export type ProjectClientMailQueueItem = NonNullable<ReturnType<typeof readProjectClientMailItem>>

function matchesFirstMail(queued: ProjectClientFirstMail, mail: ProjectClientFirstMail): boolean {
  return (
    sameProjectMailBinding(queued.binding, mail.binding) &&
    queued.subject === mail.subject &&
    queued.body === mail.body &&
    queued.type === mail.type &&
    queued.priority === mail.priority
  )
}

export function enqueueProjectClientFirstMail(
  db: OrchestrationDb,
  mail: ProjectClientFirstMail,
  pairing: ProjectMailPairing,
  onAccepted?: () => void
) {
  const root = ProjectFirstMailRootSchema.parse({ mail, pairing, mayHaveBeenDispatched: false })
  const conversationId = projectMailConversationId(root.mail.binding.rootMessageId)
  return db.messages.commitMessageMutation(() => {
    if (db.peerMail.getPeerMailConversation(conversationId)) {
      const existing = readProjectClientFirstMail(db, conversationId)
      if (
        !existing ||
        !sameProjectMailPairing(existing.root.pairing, root.pairing) ||
        !matchesFirstMail(existing.root.mail, root.mail)
      ) {
        throw new OrchestrationError(
          'request_mismatch',
          'The first message ID is already bound to a different project conversation.',
          { effectsApplied: false }
        )
      }
      onAccepted?.()
      return existing.row
    }
    if (
      db.peerRuns.getPeerRunForConversation(conversationId) ||
      db.db
        .prepare('SELECT 1 FROM federation_relay_items WHERE dispatch_id = ? LIMIT 1')
        .get(conversationId)
    ) {
      throw new OrchestrationError(
        'request_mismatch',
        'The first message ID does not name an empty project conversation.',
        { effectsApplied: false }
      )
    }
    db.db
      .prepare(
        `INSERT INTO peer_mail_conversations
           (conversation_id, role, environment_id, peer_fingerprint, local_party)
         VALUES (?, 'home', NULL, ?, ?)`
      )
      .run(conversationId, root.pairing.fingerprint, root.mail.binding.dbox.address)
    const row = db.relayQueue.enqueueFederationRelay({
      dispatchId: conversationId,
      direction: 'to_worker',
      kind: PROJECT_CLIENT_FIRST_MAIL_KIND,
      messageId: root.mail.binding.rootMessageId,
      payload: JSON.stringify(root)
    })
    onAccepted?.()
    return row
  })
}

export function writeProjectClientMailState(
  db: OrchestrationDb,
  row: FederationRelayItemRow,
  item: ProjectClientMailQueueItem['item']
): void {
  const payload = JSON.stringify(item)
  const result = db.db
    .prepare(
      `UPDATE federation_relay_items
       SET payload = ?, byte_count = ?,
           acked_at = CASE WHEN ? THEN COALESCE(acked_at, datetime('now')) ELSE acked_at END
       WHERE dispatch_id = ? AND direction = 'to_worker' AND sequence = ? AND message_id = ? AND kind = ?`
    )
    .run(
      payload,
      Buffer.byteLength(payload, 'utf8'),
      item.settlement ? 1 : 0,
      row.dispatch_id,
      row.sequence,
      row.message_id,
      row.kind
    )
  if (result.changes !== 1) {
    throw new Error('Project mail queue item changed before its state could be committed.')
  }
}
