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
import { ProjectMailAdmissionOutcomeSchema } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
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

export function readProjectReplyThread(
  db: OrchestrationDb,
  conversationId: string
): ProjectReplyThread | undefined {
  if (!isProjectMailRoute(conversationId) || db.getPeerRunForConversation(conversationId)) {
    return undefined
  }
  const first = readProjectClientFirstMail(db, conversationId)
  if (first) {
    const settlement = first.root.settlement
    if (
      settlement?.kind === 'revoked' ||
      (settlement?.kind === 'acknowledged' && settlement.outcome.kind === 'rejected')
    ) {
      return undefined
    }
    return {
      side: 'dbox',
      conversationId,
      binding: first.root.mail.binding,
      pairing: first.root.pairing
    }
  }
  const root = readProjectClientMailReceipt(db, conversationId, 1)
  if (root?.acknowledgment.outcome.kind !== 'stored') {
    return undefined
  }
  const messageId = root.acknowledgment.messageId
  const message = db.getMessageById(messageId)
  const route = db.getPeerMailMessage(messageId)
  const binding = ProjectMailBindingSchema.safeParse(parsedPayload(message?.payload ?? null)).data
  const conversation = db.getPeerMailConversation(conversationId)
  if (
    !binding ||
    binding.rootMessageId !== messageId ||
    conversationId !== projectMailConversationId(messageId) ||
    route?.conversation_id !== conversationId ||
    route.remote_party !== binding.dbox.address ||
    message?.to_handle !== binding.mini.address ||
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

export function readQueuedProjectPeerReply(
  db: OrchestrationDb,
  thread: Extract<ProjectReplyThread, { side: 'mini' }>,
  sequence: number
) {
  const row = db.getFederationRelayItem(thread.conversationId, 'to_home', sequence)
  const queued =
    row?.kind === PROJECT_PEER_REPLY_KIND
      ? ProjectPeerReplyEntrySchema.safeParse(parsedPayload(row.payload)).data
      : undefined
  return row &&
    queued &&
    sameProjectClientMailPairing(queued.pairing, thread.pairing) &&
    sameProjectMailBinding(queued.mail.binding, thread.binding)
    ? { row, queued }
    : undefined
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
    return sent?.queued.mayHaveBeenDispatched === true && sent.queued.outcome?.kind !== 'rejected'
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
  const route = db.getPeerMailMessage(original.id)
  const binding = ProjectMailBindingSchema.safeParse(parsedPayload(original.payload)).data
  const remote = thread.side === 'mini' ? thread.binding.dbox : thread.binding.mini
  return (
    original.to_handle === thread.binding[thread.side].address &&
    route?.conversation_id === thread.conversationId &&
    route.remote_party === remote.address &&
    !!binding &&
    sameProjectMailBinding(binding, thread.binding) &&
    (original.id === binding.rootMessageId
      ? thread.side === 'mini' && original.reply_to === null
      : original.thread_id === binding.rootMessageId &&
        !!original.reply_to &&
        hasProjectReplyAnchor(db, thread, original.reply_to))
  )
}
