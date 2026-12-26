import { BOT_ITEM_MAIL_SENDER } from '../../shared/bots/items/bot-item-mail-sender'
import {
  ProjectMailAcknowledgmentSchema,
  type ProjectMailAcknowledgment,
  type ProjectMailRejectionReason
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import {
  PROJECT_CLIENT_FIRST_MAIL_KIND,
  projectMailConversationId
} from '../../shared/cross-host-project-sessions/project-mail-binding'
import {
  PROJECT_CLIENT_REPLY_KIND,
  ProjectMailReplySchema
} from '../../shared/cross-host-project-sessions/project-mail-reply'
import { toSafeDisplayLine } from '../../shared/text/display-text-safety'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { peerMailSenderSnapshot } from '../runtime/orchestration/federation/peer-mail/peer-mail-sender-snapshot'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  readProjectClientMailReceipt,
  recordProjectClientMailReceipt,
  replayProjectClientMail,
  sameProjectClientMailPairing,
  type ProjectClientMailItem,
  type ProjectClientMailPairing
} from './project-client-mail-receipts'
import { ProjectClientFirstMailSchema } from './project-client-mail-store'
import { readProjectReplyAnchor } from './project-reply-thread'

export type ProjectClientMailDecision =
  | { kind: 'store'; to: string; mailboxTo?: string; runId: string | undefined }
  | { kind: 'rejected'; reason: ProjectMailRejectionReason }

type ProjectClientMailAdmission = {
  acknowledgment: ProjectMailAcknowledgment
  storedMessage?: MessageRow
}

function requestMismatch(message: string): OrchestrationError {
  return new OrchestrationError('request_mismatch', message, { effectsApplied: false })
}

export function assertProjectClientMailIdentity(item: ProjectClientMailItem): void {
  const { conversationId, messageId, sequence } = item
  const first = sequence === 1
  if (
    item.kind !== (first ? PROJECT_CLIENT_FIRST_MAIL_KIND : PROJECT_CLIENT_REPLY_KIND) ||
    (conversationId === projectMailConversationId(messageId)) !== first ||
    !ProjectMailAcknowledgmentSchema.safeParse({
      conversationId,
      messageId,
      sequence,
      outcome: { kind: 'stored' }
    }).success
  ) {
    throw requestMismatch('The project mail does not identify its original queue item.')
  }
}

export function parseProjectClientMail(item: ProjectClientMailItem) {
  let payload: unknown
  try {
    payload = JSON.parse(item.payload)
  } catch {
    return undefined
  }
  const mail =
    item.kind === PROJECT_CLIENT_FIRST_MAIL_KIND
      ? ProjectClientFirstMailSchema.safeParse(payload).data
      : ProjectMailReplySchema.safeParse(payload).data
  return mail && projectMailConversationId(mail.binding.rootMessageId) === item.conversationId
    ? mail
    : undefined
}

export function commitProjectClientMail(
  db: OrchestrationDb,
  item: ProjectClientMailItem,
  pairing: ProjectClientMailPairing,
  decide: (
    mail: NonNullable<ReturnType<typeof parseProjectClientMail>>
  ) => ProjectClientMailDecision
): ProjectClientMailAdmission {
  assertProjectClientMailIdentity(item)
  const { conversationId, messageId } = item
  return db.messages.commitMessageMutation(() => {
    const replayed = replayProjectClientMail(db, item, pairing)
    if (replayed) {
      return { acknowledgment: replayed }
    }

    const first = item.kind === PROJECT_CLIENT_FIRST_MAIL_KIND
    if (db.peerRuns.getPeerRunForConversation(conversationId)) {
      throw requestMismatch('The incoming project conversation is already used by a Run.')
    }
    if (first) {
      if (
        db.peerMail.getPeerMailConversation(conversationId) ||
        db.db
          .prepare('SELECT 1 FROM federation_relay_items WHERE dispatch_id = ? LIMIT 1')
          .get(conversationId)
      ) {
        throw requestMismatch('The incoming project conversation ID is already in use.')
      }
    } else {
      const root = readProjectClientMailReceipt(db, conversationId, 1)
      if (!root || !sameProjectClientMailPairing(root.receipt.pairing, pairing)) {
        throw requestMismatch('The project continuation has no root for this pairing.')
      }
    }

    const mail = parseProjectClientMail(item)
    const replyTo = mail && 'replyTo' in mail ? mail.replyTo : undefined
    const from = mail && (toSafeDisplayLine(mail.senderLabel) || mail.binding.dbox.address)
    const decision =
      mail &&
      from !== BOT_ITEM_MAIL_SENDER &&
      !db.peerMail.getPeerMailMessage(messageId) &&
      !db.inbox.getMessageById(messageId) &&
      (first ||
        (replyTo &&
          readProjectReplyAnchor(db, {
            conversationId,
            binding: mail.binding,
            side: 'mini',
            replyTo
          })))
        ? decide(mail)
        : ({ kind: 'rejected', reason: 'delivery_failed' } as const)
    const delivery =
      mail && from && decision.kind === 'store' && mail.binding.mini.address === decision.to
        ? { mail, from, recipient: decision }
        : undefined
    const outcome = delivery
      ? ({ kind: 'stored' } as const)
      : decision.kind === 'rejected'
        ? decision
        : ({ kind: 'rejected', reason: 'recipient_gone' } as const)

    if (first) {
      db.db
        .prepare(
          `INSERT INTO peer_mail_conversations
             (conversation_id, role, environment_id, peer_fingerprint, local_party)
           VALUES (?, 'home', NULL, ?, ?)`
        )
        .run(conversationId, pairing.pairingFingerprint, delivery?.recipient.to ?? null)
    }

    let storedMessage: MessageRow | undefined
    if (delivery) {
      const { mail, from, recipient } = delivery
      const mailboxTo = recipient.mailboxTo ?? recipient.to
      const inserted = db.peerMail.insertPeerMailMessage({
        conversationId,
        remoteParty: mail.binding.dbox.address,
        message: {
          id: messageId,
          from,
          to: mailboxTo,
          runId: recipient.runId,
          subject: mail.subject,
          body: mail.body,
          type: 'type' in mail ? mail.type : 'status',
          priority: 'priority' in mail ? mail.priority : undefined,
          threadId: replyTo ? mail.binding.rootMessageId : undefined,
          replyTo,
          payload: JSON.stringify(mail.binding),
          answerSenderSnapshot: peerMailSenderSnapshot(from, mail.sender)
        }
      })
      if (inserted.duplicate || inserted.message.to_handle !== mailboxTo) {
        throw requestMismatch('The project mail did not land in its canonical recipient mailbox.')
      }
      storedMessage = inserted.message
    }
    const acknowledgment = recordProjectClientMailReceipt(db, item, pairing, outcome)
    return { acknowledgment, storedMessage }
  })
}
