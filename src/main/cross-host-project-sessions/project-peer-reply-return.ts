import { createHash } from 'node:crypto'
import * as z from 'zod'
import {
  ProjectMailAcknowledgmentSchema,
  ProjectMailAdmissionOutcomeSchema,
  type ProjectMailAcknowledgment,
  type ProjectMailRejectionReason
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { projectMailConversationId } from '../../shared/cross-host-project-sessions/project-mail-binding'
import {
  PROJECT_PEER_REPLY_KIND,
  PROJECT_PEER_REPLY_MAX_BYTES,
  PROJECT_RETURN_MAIL_RECEIPT_KIND,
  ProjectMailReplySchema,
  sameProjectMailBinding
} from '../../shared/cross-host-project-sessions/project-mail-reply'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { toSafeDisplayLine } from '../../shared/text/display-text-safety'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { peerMailSenderSnapshot } from '../runtime/orchestration/federation/peer-mail/peer-mail-sender-snapshot'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  ProjectMailPairingSchema,
  readProjectClientFirstMail,
  sameProjectMailPairing,
  type ProjectMailPairing
} from './project-client-mail-store'
import {
  hasProjectReplyAnchor,
  projectReplyQueueSequence,
  readDboxProjectReplyThread,
  readProjectReplyThread,
  type ProjectReplyThread
} from './project-reply-thread'

const PROJECT_RETURN_DIRECTION = 'to_home'

const ProjectReplyReturnReceiptSchema = lazyZodSchema(() =>
  z.strictObject({
    pairing: ProjectMailPairingSchema.optional(),
    payloadDigest: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    outcome: ProjectMailAdmissionOutcomeSchema
  })
)

type DboxProjectReplyThread = Extract<ProjectReplyThread, { side: 'dbox' }>
export type ProjectPeerReplyReturnItem = Omit<ProjectMailAcknowledgment, 'outcome'> & {
  kind?: string
  payload: string
}

type ReturnDecision =
  | { kind: 'store'; to: string; mailboxTo?: string; runId: string | undefined }
  | { kind: 'rejected'; reason: ProjectMailRejectionReason }

type ReturnAdmission = {
  acknowledgment: ProjectMailAcknowledgment
  storedMessage?: MessageRow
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

function requestMismatch(message: string): OrchestrationError {
  return new OrchestrationError('request_mismatch', message, { effectsApplied: false })
}

export function bindProjectReturnReceiptsBeforeReset(db: OrchestrationDb): void {
  const legacyReceipts = db.db
    .prepare(
      `SELECT dispatch_id, sequence, payload FROM federation_relay_items
       WHERE direction = 'to_home' AND kind = ? AND acked_at IS NOT NULL
         AND CASE WHEN json_valid(payload) THEN json_type(payload, '$.pairing') IS NULL END`
    )
    .all(PROJECT_RETURN_MAIL_RECEIPT_KIND)
  const update = db.db.prepare(
    `UPDATE federation_relay_items SET payload = ?, byte_count = ?
     WHERE dispatch_id = ? AND direction = 'to_home' AND sequence = ? AND kind = ?`
  )
  for (const { dispatch_id, sequence, payload } of legacyReceipts) {
    const root = readProjectClientFirstMail(db, String(dispatch_id))
    const receipt = ProjectReplyReturnReceiptSchema.safeParse(parseJson(String(payload))).data
    if (root && receipt) {
      const bound = JSON.stringify({ ...receipt, pairing: root.root.pairing })
      update.run(
        bound,
        Buffer.byteLength(bound, 'utf8'),
        dispatch_id,
        sequence,
        PROJECT_RETURN_MAIL_RECEIPT_KIND
      )
    }
  }
}

function readProjectReplyReturn(
  db: OrchestrationDb,
  item: ProjectPeerReplyReturnItem,
  pairing: ProjectMailPairing
) {
  const { conversationId, messageId, sequence } = item
  if (
    item.kind !== PROJECT_PEER_REPLY_KIND ||
    Buffer.byteLength(item.payload, 'utf8') > PROJECT_PEER_REPLY_MAX_BYTES ||
    !ProjectMailAcknowledgmentSchema.safeParse({
      conversationId,
      messageId,
      sequence,
      outcome: { kind: 'stored' }
    }).success
  ) {
    throw requestMismatch('The reply does not identify a project mail delivery for this pairing.')
  }
  const mail = ProjectMailReplySchema.safeParse(parseJson(item.payload)).data
  if (
    !mail ||
    projectMailConversationId(mail.binding.rootMessageId) !== conversationId ||
    mail.binding.rootMessageId === messageId
  ) {
    throw requestMismatch('The reply does not identify a project mail delivery for this pairing.')
  }

  const root = readProjectClientFirstMail(db, conversationId)
  if (root) {
    if (!sameProjectMailPairing(root.root.pairing, pairing)) {
      throw requestMismatch('The reply does not identify a project mail delivery for this pairing.')
    }
    if (!sameProjectMailBinding(root.root.mail.binding, mail.binding)) {
      throw requestMismatch('The reply does not match the persistent project mail binding.')
    }
  } else {
    const conversation = db.peerMail.getPeerMailConversation(conversationId)
    // A reset deletes the queue, but keeps the conversation's authenticated owner.
    if (
      conversation?.role !== 'home' ||
      conversation.environment_id !== null ||
      conversation.local_pane_key !== null ||
      conversation.local_party !== mail.binding.dbox.address ||
      conversation.peer_fingerprint !== pairing.fingerprint ||
      db.peerRuns.getPeerRunForConversation(conversationId) ||
      db.relayItems.getFederationRelayItem(conversationId, 'to_worker', 1)
    ) {
      throw requestMismatch('The reply does not identify a project mail delivery for this pairing.')
    }
  }
  const row = db.relayItems.getFederationRelayItem(
    conversationId,
    PROJECT_RETURN_DIRECTION,
    sequence
  )
  if (!row) {
    if (root) {
      return { mail }
    }
    if (
      db.peerMail.getPeerMailMessage(messageId) ||
      db.inbox.getMessageById(messageId) ||
      projectReplyQueueSequence(db, conversationId, PROJECT_RETURN_DIRECTION, messageId) !==
        undefined
    ) {
      throw requestMismatch('The original project return no longer has an exact receipt.')
    }
    return {
      mail,
      replay: {
        acknowledgment: {
          conversationId,
          messageId,
          sequence,
          outcome: { kind: 'rejected', reason: 'delivery_failed' }
        }
      } satisfies ReturnAdmission
    }
  }
  const receipt = ProjectReplyReturnReceiptSchema.safeParse(parseJson(row.payload)).data
  if (
    row.kind !== PROJECT_RETURN_MAIL_RECEIPT_KIND ||
    row.message_id !== messageId ||
    !receipt ||
    (receipt.pairing ? !sameProjectMailPairing(receipt.pairing, pairing) : !root) ||
    receipt.payloadDigest !== payloadDigest(item.payload)
  ) {
    throw requestMismatch('The original project return sequence belongs to a different reply.')
  }
  return {
    mail,
    replay: { acknowledgment: { conversationId, messageId, sequence, outcome: receipt.outcome } }
  }
}

export function commitProjectPeerReplyReturn(
  db: OrchestrationDb,
  item: ProjectPeerReplyReturnItem,
  pairing: ProjectMailPairing,
  decide: (thread: DboxProjectReplyThread) => ReturnDecision
): ReturnAdmission {
  const { conversationId, messageId, sequence } = item
  return db.messages.commitMessageMutation(() => {
    const { mail, replay } = readProjectReplyReturn(db, item, pairing)
    if (replay) {
      return replay
    }
    if (
      projectReplyQueueSequence(db, conversationId, PROJECT_RETURN_DIRECTION, messageId) !==
      undefined
    ) {
      throw requestMismatch('The same project reply arrived with a different queue sequence.')
    }
    const dbox = readDboxProjectReplyThread(db, conversationId)
    const thread = dbox?.thread
    let decision: ReturnDecision
    if (!thread || dbox.rejection) {
      decision = { kind: 'rejected', reason: dbox?.rejection ?? 'unauthorized' }
    } else if (
      !hasProjectReplyAnchor(db, thread, mail.replyTo) ||
      db.peerMail.getPeerMailMessage(messageId) ||
      db.inbox.getMessageById(messageId) ||
      projectReplyQueueSequence(db, conversationId, 'to_worker', messageId) !== undefined
    ) {
      decision = { kind: 'rejected', reason: 'delivery_failed' }
    } else {
      decision = decide(thread)
    }

    let storedMessage: MessageRow | undefined
    if (decision.kind === 'store' && decision.to === mail.binding.dbox.address) {
      const mailboxTo = decision.mailboxTo ?? decision.to
      const from = toSafeDisplayLine(mail.senderLabel) || mail.binding.mini.address
      const inserted = db.peerMail.insertPeerMailMessage({
        conversationId,
        remoteParty: mail.binding.mini.address,
        message: {
          id: messageId,
          from,
          to: mailboxTo,
          runId: decision.runId,
          subject: mail.subject,
          body: mail.body,
          threadId: mail.binding.rootMessageId,
          replyTo: mail.replyTo,
          payload: JSON.stringify(mail.binding),
          answerSenderSnapshot: peerMailSenderSnapshot(from, mail.sender)
        }
      })
      if (inserted.duplicate || inserted.message.to_handle !== mailboxTo) {
        throw requestMismatch('The project reply did not land in its canonical recipient mailbox.')
      }
      storedMessage = inserted.message
    }

    const outcome = storedMessage
      ? ({ kind: 'stored' } as const)
      : decision.kind === 'rejected'
        ? decision
        : ({ kind: 'rejected', reason: 'recipient_gone' } as const)
    const receipt = JSON.stringify({ pairing, payloadDigest: payloadDigest(item.payload), outcome })
    db.db
      .prepare(
        `INSERT INTO federation_relay_items
       (dispatch_id, direction, sequence, message_id, kind, payload, byte_count, acked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
      )
      .run(
        conversationId,
        PROJECT_RETURN_DIRECTION,
        sequence,
        messageId,
        PROJECT_RETURN_MAIL_RECEIPT_KIND,
        receipt,
        Buffer.byteLength(receipt, 'utf8')
      )
    return { acknowledgment: { conversationId, messageId, sequence, outcome }, storedMessage }
  })
}

export async function admitProjectPeerReplyReturn(args: {
  runtime: OrcaRuntimeService
  item: ProjectPeerReplyReturnItem
  pairing: ProjectMailPairing
  withCurrent: (
    thread: DboxProjectReplyThread,
    commit: (decision: ReturnDecision) => ReturnAdmission
  ) => Promise<ReturnAdmission>
}): Promise<ProjectMailAcknowledgment> {
  const { runtime, item, pairing } = args
  const db = runtime.getOrchestrationDb()
  const { replay } = readProjectReplyReturn(db, item, pairing)
  if (replay) {
    return replay.acknowledgment
  }
  const thread = readProjectReplyThread(db, item.conversationId)
  const admitted =
    thread?.side === 'dbox'
      ? await args.withCurrent(thread, (decision) => {
          if (runtime.getOrchestrationDb() !== db) {
            throw requestMismatch('The local Orca profile changed before the reply was delivered.')
          }
          return commitProjectPeerReplyReturn(db, item, pairing, () => decision)
        })
      : commitProjectPeerReplyReturn(db, item, pairing, () => ({
          kind: 'rejected',
          reason: 'unauthorized'
        }))
  if (admitted.storedMessage) {
    runtime.notifyMessageArrived(admitted.storedMessage.to_handle, admitted.storedMessage.type)
    runtime.notifyPeerMailReturned()
  }
  return admitted.acknowledgment
}
