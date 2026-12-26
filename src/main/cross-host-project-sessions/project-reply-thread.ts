import * as z from 'zod'
import {
  ProjectMailBindingSchema,
  projectMailConversationId,
  type ProjectMailBinding
} from '../../shared/cross-host-project-sessions/project-mail-binding'
import {
  PROJECT_PEER_REPLY_KIND,
  ProjectMailReplySchema,
  sameProjectMailBinding
} from '../../shared/cross-host-project-sessions/project-mail-reply'
import {
  ProjectMailAdmissionOutcomeSchema,
  ProjectMailRejectionReasonSchema,
  type ProjectMailRejectionReason
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type {
  FederationRelayDirection,
  MessageRow
} from '../runtime/orchestration/db/orchestration-records'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  ProjectClientMailPairingSchema,
  readProjectClientMailReceipt,
  sameProjectClientMailPairing,
  type ProjectClientMailPairing
} from './project-client-mail-receipts'
import {
  readProjectClientFirstMail,
  readProjectClientMailItem,
  sameProjectMailPairing,
  type ProjectMailPairing
} from './project-client-mail-store'
import { projectMailMessageOwnedByRecipient } from './project-mail-delivery-notice'

export type ProjectReplyThread = {
  conversationId: string
  binding: ProjectMailBinding
} & (
  | { side: 'mini'; pairing: ProjectClientMailPairing }
  | { side: 'dbox'; pairing: ProjectMailPairing }
)

const ProjectPeerReplyEntrySchema = lazyZodSchema(() =>
  z.strictObject({
    mail: ProjectMailReplySchema,
    pairing: ProjectClientMailPairingSchema,
    mayHaveBeenDispatched: z.boolean(),
    attempts: z.int().nonnegative().optional(),
    localSettlement: z
      .union([ProjectMailRejectionReasonSchema, z.literal('delivery_unverified')])
      .optional(),
    outcome: ProjectMailAdmissionOutcomeSchema.optional()
  })
)

function parsedPayload(payload: string | null): unknown {
  try {
    return payload === null ? undefined : JSON.parse(payload)
  } catch {
    return undefined
  }
}

export function isProjectMailRoute(conversationId: string): boolean {
  return conversationId.startsWith('projectconv_')
}

export function requireSameProjectReplyThread(
  current: ProjectReplyThread | undefined,
  expected: ProjectReplyThread
): void {
  if (
    current?.side !== expected.side ||
    current.conversationId !== expected.conversationId ||
    !sameProjectMailBinding(current.binding, expected.binding) ||
    !(current.side === 'dbox' && expected.side === 'dbox'
      ? sameProjectMailPairing(current.pairing, expected.pairing)
      : current.side === 'mini' &&
        expected.side === 'mini' &&
        sameProjectClientMailPairing(current.pairing, expected.pairing))
  ) {
    throw new OrchestrationError('request_mismatch', 'The project mail conversation changed.', {
      effectsApplied: false
    })
  }
}

export function readDboxProjectReplyThread(
  db: OrchestrationDb,
  conversationId: string
):
  | {
      thread: Extract<ProjectReplyThread, { side: 'dbox' }>
      rejection?: ProjectMailRejectionReason
    }
  | undefined {
  if (
    !isProjectMailRoute(conversationId) ||
    db.peerRuns.getPeerRunForConversation(conversationId)
  ) {
    return undefined
  }
  const first = readProjectClientFirstMail(db, conversationId)
  if (!first) {
    return undefined
  }
  const settlement = first.root.settlement
  const rejection =
    settlement?.kind === 'revoked'
      ? (settlement.closedReason ??
        (settlement.reasonCode === 'delivery_unverified' ? 'unauthorized' : settlement.reasonCode))
      : settlement?.kind === 'acknowledged' && settlement.outcome.kind === 'rejected'
        ? settlement.outcome.reason
        : undefined
  return {
    thread: {
      side: 'dbox',
      conversationId,
      binding: first.root.mail.binding,
      pairing: first.root.pairing
    },
    rejection
  }
}

export function readProjectReplyThread(
  db: OrchestrationDb,
  conversationId: string
): ProjectReplyThread | undefined {
  if (
    !isProjectMailRoute(conversationId) ||
    db.peerRuns.getPeerRunForConversation(conversationId)
  ) {
    return undefined
  }
  const dbox = readDboxProjectReplyThread(db, conversationId)
  if (dbox) {
    return dbox.rejection ? undefined : dbox.thread
  }
  const root = readProjectClientMailReceipt(db, conversationId, 1)
  if (root?.acknowledgment.outcome.kind !== 'stored') {
    return undefined
  }
  const messageId = root.acknowledgment.messageId
  const message = db.inbox.getMessageById(messageId)
  const route = db.peerMail.getPeerMailMessage(messageId)
  const binding = ProjectMailBindingSchema.safeParse(parsedPayload(message?.payload ?? null)).data
  const conversation = db.peerMail.getPeerMailConversation(conversationId)
  if (
    !message ||
    !binding ||
    binding.rootMessageId !== messageId ||
    conversationId !== projectMailConversationId(messageId) ||
    route?.conversation_id !== conversationId ||
    route.remote_party !== binding.dbox.address ||
    !projectMailMessageOwnedByRecipient(db, binding.mini.address, message) ||
    conversation?.local_party !== binding.mini.address
  ) {
    return undefined
  }
  return { side: 'mini', conversationId, binding, pairing: root.receipt.pairing }
}

export function projectReplyQueueSequence(
  db: OrchestrationDb,
  conversationId: string,
  direction: FederationRelayDirection,
  messageId: string
): number | undefined {
  const key = db.db
    .prepare(
      `SELECT sequence FROM federation_relay_items
     WHERE dispatch_id = ? AND direction = ? AND message_id = ?`
    )
    .get(conversationId, direction, messageId)
  return z.object({ sequence: z.int().positive() }).safeParse(key).data?.sequence
}

export function readProjectPeerReplyQueueItem(
  db: OrchestrationDb,
  conversationId: string,
  sequence: number
) {
  const row = db.relayItems.getFederationRelayItem(conversationId, 'to_home', sequence)
  const queued =
    row?.kind === PROJECT_PEER_REPLY_KIND
      ? ProjectPeerReplyEntrySchema.safeParse(parsedPayload(row.payload)).data
      : undefined
  return row &&
    queued &&
    conversationId === projectMailConversationId(queued.mail.binding.rootMessageId) &&
    row.message_id !== queued.mail.binding.rootMessageId
    ? { row, queued }
    : undefined
}

export function readQueuedProjectPeerReply(
  db: OrchestrationDb,
  thread: Extract<ProjectReplyThread, { side: 'mini' }>,
  sequence: number
) {
  const entry = readProjectPeerReplyQueueItem(db, thread.conversationId, sequence)
  return entry &&
    sameProjectClientMailPairing(entry.queued.pairing, thread.pairing) &&
    sameProjectMailBinding(entry.queued.mail.binding, thread.binding)
    ? entry
    : undefined
}

export function projectReplyRootWasRemoved(
  db: OrchestrationDb,
  { row, queued }: NonNullable<ReturnType<typeof readProjectPeerReplyQueueItem>>
): boolean {
  const binding = queued.mail.binding
  if (db.inbox.getMessageById(binding.rootMessageId)) {
    return false
  }
  const receipt = readProjectClientMailReceipt(db, row.dispatch_id, 1)
  const route = db.peerMail.getPeerMailMessage(binding.rootMessageId)
  return (
    receipt?.acknowledgment.outcome.kind === 'stored' &&
    receipt.acknowledgment.messageId === binding.rootMessageId &&
    sameProjectClientMailPairing(receipt.receipt.pairing, queued.pairing) &&
    route?.conversation_id === row.dispatch_id &&
    route.remote_party === binding.dbox.address &&
    db.peerMail.getPeerMailConversation(row.dispatch_id)?.local_party === binding.mini.address
  )
}

export function hasProjectReplyAnchor(
  db: OrchestrationDb,
  thread: ProjectReplyThread,
  replyTo: string
): boolean {
  const sequence = projectReplyQueueSequence(
    db,
    thread.conversationId,
    thread.side === 'mini' ? 'to_home' : 'to_worker',
    replyTo
  )
  if (sequence === undefined) {
    return false
  }
  if (thread.side === 'mini') {
    const sent = readQueuedProjectPeerReply(db, thread, sequence)
    return (
      sent?.queued.mayHaveBeenDispatched === true &&
      (sent.queued.outcome?.kind === 'stored' ||
        (sent.queued.outcome === undefined && sent.queued.localSettlement === undefined))
    )
  }
  const sent = readProjectClientMailItem(db, thread.conversationId, sequence)
  return (
    sent?.item.mayHaveBeenDispatched === true &&
    sent.item.settlement?.kind !== 'revoked' &&
    !(
      sent.item.settlement?.kind === 'acknowledged' &&
      sent.item.settlement.outcome.kind === 'rejected'
    ) &&
    sameProjectMailPairing(sent.item.pairing, thread.pairing) &&
    sameProjectMailBinding(sent.item.mail.binding, thread.binding)
  )
}

export function readProjectReplyAnchor(
  db: OrchestrationDb,
  args: {
    conversationId: string
    binding: ProjectMailBinding
    side: ProjectReplyThread['side']
    replyTo: string
  }
): boolean {
  const thread = readProjectReplyThread(db, args.conversationId)
  return (
    thread?.side === args.side &&
    sameProjectMailBinding(thread.binding, args.binding) &&
    hasProjectReplyAnchor(db, thread, args.replyTo)
  )
}

export function originalBelongsToThread(
  db: OrchestrationDb,
  thread: ProjectReplyThread,
  original: MessageRow
): boolean {
  return (
    originalProjectMailIdentityMatches(db, thread, original) &&
    (typeof original.reply_to !== 'string' || hasProjectReplyAnchor(db, thread, original.reply_to))
  )
}

export function originalProjectMailIdentityMatches(
  db: OrchestrationDb,
  thread: ProjectReplyThread,
  original: MessageRow
): boolean {
  const route = db.peerMail.getPeerMailMessage(original.id)
  const binding = ProjectMailBindingSchema.safeParse(parsedPayload(original.payload)).data
  const ownAddress = thread.binding[thread.side].address
  const remote = thread.side === 'mini' ? thread.binding.dbox : thread.binding.mini
  return (
    projectMailMessageOwnedByRecipient(db, ownAddress, original) &&
    route?.conversation_id === thread.conversationId &&
    route.remote_party === remote.address &&
    !!binding &&
    sameProjectMailBinding(binding, thread.binding) &&
    (original.id === binding.rootMessageId
      ? thread.side === 'mini' && original.reply_to === null
      : original.thread_id === binding.rootMessageId && !!original.reply_to)
  )
}
