import type { ProjectMailQueuedReceipt } from '../../shared/cross-host-project-sessions/project-mail-receipt'
import { replySubject } from '../../shared/orchestration/mailbox/reply-subject'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { PeerMailMessageRow } from '../runtime/orchestration/db/federation/peer-mail-store'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import {
  peerMailMessageId,
  peerMailSender,
  peerMailSenderLabel
} from '../runtime/orchestration/federation/peer-mail/peer-mail-delivery'
import { notifyPeerMailQueued } from '../runtime/orchestration/federation/peer-mail/peer-mail-waiters'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  requireProjectMailCaller,
  sameProjectMailCaller,
  type ProjectMailCallerInput
} from './project-mail-caller'
import type { ProjectMailRecipient } from './project-mail-current-workspace'
import {
  projectMailRejectionError,
  withProjectMailRejectionNotice
} from './project-mail-delivery-notice'
import {
  originalProjectMailIdentityMatches,
  readDboxProjectReplyThread,
  readProjectReplyThread,
  type ProjectReplyThread
} from './project-reply-thread'
import { enqueueProjectReply } from './project-reply-mail-store'
import { wakeProjectClientSessionReplyFlush } from './project-client-session-relay'

type ProjectReplyReceipt = ProjectMailQueuedReceipt & { message: { subject: string }; to: string }

export async function replyToProjectMail(
  args: Omit<ProjectMailCallerInput, 'from'> & {
    runtime: OrcaRuntimeService
    original: MessageRow
    route: PeerMailMessageRow
    params: { body: string; from?: string; on?: string; run?: string }
    orchestrationMutation?: Parameters<typeof peerMailMessageId>[0]
    recordMutationReceipt?: (receipt: unknown) => void
    signal?: AbortSignal
    withCurrent: (
      thread: ProjectReplyThread,
      commit: (authority: {
        memberRef: string
        recipient: ProjectMailRecipient
        grantRevision: number
      }) => ProjectReplyReceipt
    ) => Promise<ProjectReplyReceipt>
  }
): Promise<ProjectReplyReceipt> {
  const { runtime, route, original, params } = args
  const db = runtime.getOrchestrationDb()
  const dbox = readDboxProjectReplyThread(db, route.conversation_id)
  const thread = dbox?.thread ?? readProjectReplyThread(db, route.conversation_id)
  if (
    !thread ||
    route.message_id !== original.id ||
    !originalProjectMailIdentityMatches(db, thread, original)
  ) {
    throw new OrchestrationError('request_mismatch', 'The project conversation is unavailable.', {
      effectsApplied: false
    })
  }
  const own = thread.binding[thread.side]
  const profile = runtime.requireStore()
  const readCaller = () =>
    requireProjectMailCaller(
      runtime,
      db,
      { ...args, from: params.from },
      { to: own.address, orcaSessionId: own.orcaSessionId }
    )
  const caller = readCaller()
  if (params.on !== undefined || (params.run !== undefined && params.run !== original.run_id)) {
    throw new OrchestrationError(
      'request_mismatch',
      'The project reply uses the original conversation and mailbox.',
      { effectsApplied: false }
    )
  }
  const id = peerMailMessageId(args.orchestrationMutation)
  const subject = replySubject(original.subject)
  const to = thread.side === 'mini' ? thread.binding.dbox.address : thread.binding.mini.address
  const assertCurrent = () => {
    args.signal?.throwIfAborted()
    if (runtime.getOrchestrationDb() !== db || runtime.requireStore() !== profile) {
      throw new OrchestrationError(
        'request_mismatch',
        'The project mail sender workspace changed.',
        { effectsApplied: false }
      )
    }
    const current = readCaller()
    if (!sameProjectMailCaller(caller, current)) {
      throw new OrchestrationError(
        'request_mismatch',
        'The project mail sender workspace changed.',
        { effectsApplied: false }
      )
    }
    return current
  }
  const submit = async () => {
    if (dbox?.rejection) {
      throw projectMailRejectionError(dbox.rejection)
    }
    return args.withCurrent(thread, (current) => {
      assertCurrent()
      if (
        !sameProjectMailCaller(caller, current.recipient) ||
        current.memberRef !== own.memberRef ||
        current.grantRevision !== thread.binding.grantRevision
      ) {
        throw new OrchestrationError(
          'project_mail_scope_changed',
          'The project mail grant or sender workspace changed.',
          { effectsApplied: false }
        )
      }
      const result: ProjectReplyReceipt = {
        message: { id, subject },
        to,
        conversationId: route.conversation_id,
        delivery: 'queued'
      }
      enqueueProjectReply(
        db,
        thread,
        original,
        id,
        {
          subject,
          body: params.body,
          sender: peerMailSender(runtime, caller.to),
          senderLabel: peerMailSenderLabel(runtime, caller.to)
        },
        () => args.recordMutationReceipt?.(result)
      )
      return result
    })
  }
  const receipt = await (thread.side === 'dbox'
    ? withProjectMailRejectionNotice(
        {
          runtime,
          db,
          to: caller.to,
          resolveTarget: () => {
            const current = assertCurrent()
            return { to: current.mailboxTo, runId: current.runId }
          },
          subject,
          messageId: id,
          rootMessageId: thread.binding.rootMessageId,
          assertCurrent
        },
        submit
      )
    : submit())
  notifyPeerMailQueued(db.db)
  if (thread.side === 'mini') {
    wakeProjectClientSessionReplyFlush(runtime, thread.pairing.environmentId)
  }
  return receipt
}
