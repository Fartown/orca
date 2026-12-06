import { formatOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import type { ProjectMailQueuedReceipt } from '../../shared/cross-host-project-sessions/project-mail-receipt'
import { replySubject } from '../../shared/orchestration/mailbox/reply-subject'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  sessionCallerOf,
  type OrchestrationEntryCaller
} from '../runtime/orchestration/addressing/orchestration-caller-identity'
import type { PeerMailMessageRow } from '../runtime/orchestration/db/federation/peer-mail-store'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import {
  peerMailMessageId,
  peerMailSender,
  peerMailSenderLabel
} from '../runtime/orchestration/federation/peer-mail/peer-mail-delivery'
import { notifyPeerMailQueued } from '../runtime/orchestration/federation/peer-mail/peer-mail-waiters'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { readProjectReplyThread, type ProjectReplyThread } from './project-reply-thread'
import { enqueueProjectReply } from './project-reply-mail-store'

type ProjectReplyReceipt = ProjectMailQueuedReceipt & { message: { subject: string }; to: string }

export async function replyToProjectMail(args: {
  runtime: OrcaRuntimeService
  original: MessageRow
  route: PeerMailMessageRow
  params: { body: string; from?: string; on?: string; run?: string }
  orchestrationCaller?: OrchestrationEntryCaller
  orchestrationMutation?: Parameters<typeof peerMailMessageId>[0]
  recordMutationReceipt?: (receipt: unknown) => void
  signal?: AbortSignal
  withCurrent: (
    thread: ProjectReplyThread,
    commit: (authority: {
      memberRef: string
      address: string
      grantRevision: number
      workspaceId: string
    }) => ProjectReplyReceipt
  ) => Promise<ProjectReplyReceipt>
}): Promise<ProjectReplyReceipt> {
  const { runtime, route, original, params } = args
  const db = runtime.getOrchestrationDb()
  const thread = readProjectReplyThread(db, route.conversation_id)
  const caller = sessionCallerOf(args.orchestrationCaller)
  if (!thread || route.message_id !== original.id) {
    throw new OrchestrationError('request_mismatch', 'The project conversation is unavailable.', {
      effectsApplied: false
    })
  }
  const own = thread.binding[thread.side]
  if (
    !caller ||
    caller.terminalHandle !== null ||
    caller.address !== formatOrcaSessionAddress(caller.orcaSessionId) ||
    caller.address !== own.address ||
    (params.from !== undefined && params.from !== caller.address)
  ) {
    throw new OrchestrationError(
      'project_mail_caller_required',
      'Reply from the local native chat that received this project mail.',
      { effectsApplied: false }
    )
  }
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
  const receipt = await args.withCurrent(thread, (current) => {
    args.signal?.throwIfAborted()
    if (
      runtime.getOrchestrationDb() !== db ||
      current.workspaceId !== caller.workspaceId ||
      current.memberRef !== own.memberRef ||
      current.address !== own.address ||
      current.grantRevision !== thread.binding.grantRevision
    ) {
      throw new OrchestrationError(
        'request_mismatch',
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
        sender: peerMailSender(runtime, caller.address),
        senderLabel: peerMailSenderLabel(runtime, caller.address)
      },
      () => args.recordMutationReceipt?.(result)
    )
    return result
  })
  notifyPeerMailQueued(db.db)
  return receipt
}
