import {
  formatOrcaSessionAddress,
  parseOrcaSessionAddress
} from '../../shared/agent-session/identity/orca-session-address'
import { projectMailConversationId } from '../../shared/cross-host-project-sessions/project-mail-binding'
import type { ProjectMailQueuedReceipt } from '../../shared/cross-host-project-sessions/project-mail-receipt'
import { projectSessionMemberRef } from '../../shared/cross-host-project-sessions/project-session-pull'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationSessionCaller } from '../runtime/orchestration/addressing/orchestration-caller-identity'
import { resolveOrcaSessionParty } from '../runtime/orchestration/addressing/orchestration-party'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import {
  peerMailMessageId,
  peerMailSender,
  peerMailSenderLabel
} from '../runtime/orchestration/federation/peer-mail/peer-mail-delivery'
import { notifyPeerMailQueued } from '../runtime/orchestration/federation/peer-mail/peer-mail-waiters'
import { structuredSessionMailReach } from '../runtime/orchestration/mailbox/routing/structured-session-mail-address'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  enqueueProjectClientFirstMail,
  type ProjectClientFirstMail
} from './project-client-mail-store'
import { resolveProjectClientListAnchor } from './project-session-list-anchor'
import { withProjectClientMailTarget } from './project-session-visibility'

export async function sendProjectClientFirstMail(args: {
  runtime: OrcaRuntimeService
  caller: OrchestrationSessionCaller | undefined
  installationId: string
  to: string
  content: Pick<ProjectClientFirstMail, 'subject' | 'body' | 'type' | 'priority'>
  orchestrationMutation?: Parameters<typeof peerMailMessageId>[0]
  recordMutationReceipt?: (receipt: unknown) => void
  signal?: AbortSignal
}) {
  const { runtime, caller, to } = args
  if (
    !caller ||
    caller.terminalHandle !== null ||
    caller.address !== formatOrcaSessionAddress(caller.orcaSessionId)
  ) {
    throw new OrchestrationError(
      'project_mail_caller_required',
      'Send project mail from a local native chat session.',
      { effectsApplied: false }
    )
  }
  if (!parseOrcaSessionAddress(to)) {
    throw new OrchestrationError(
      'invalid_argument',
      'Choose the Orca session address from the shared project session list.',
      { effectsApplied: false }
    )
  }

  const profile = runtime.requireStore()
  const anchor = await resolveProjectClientListAnchor(runtime, { worktreeId: caller.workspaceId })
  const dboxMemberRef = projectSessionMemberRef(anchor)
  const id = peerMailMessageId(args.orchestrationMutation)
  const receipt = {
    message: { id, to },
    conversationId: projectMailConversationId(id),
    client: args.installationId,
    delivery: 'queued'
  } satisfies ProjectMailQueuedReceipt & { message: { to: string }; client: string }
  const db = await withProjectClientMailTarget(
    runtime,
    { installationId: args.installationId, address: to, dboxMemberRef },
    ({ deviceId, fingerprint, installationId, grantRevision, miniMemberRef }) => {
      args.signal?.throwIfAborted()
      const db = runtime.getOrchestrationDb()
      const records = readAgentSessionRecordStore()
      const record = records?.getRecord(caller.sessionId)
      const reach = records && record ? structuredSessionMailReach(records, record, db) : null
      if (
        runtime.requireStore() !== profile ||
        reach?.kind !== 'reachable' ||
        reach.session.sessionId !== caller.sessionId ||
        reach.session.location.workspaceId !== caller.workspaceId ||
        reach.session.location.executionHostId !== anchor.rawHostId ||
        resolveOrcaSessionParty(caller.sessionId, db).address !== caller.address
      ) {
        throw new OrchestrationError(
          'project_mail_caller_required',
          'The sending session no longer owns its project mailbox.',
          { effectsApplied: false }
        )
      }
      enqueueProjectClientFirstMail(
        db,
        {
          ...args.content,
          binding: {
            collabScope: 'project_session',
            rootMessageId: id,
            grantRevision,
            dbox: { memberRef: dboxMemberRef, address: caller.address },
            mini: { memberRef: miniMemberRef, address: to }
          },
          senderLabel: peerMailSenderLabel(runtime, caller.address),
          sender: peerMailSender(runtime, caller.address)
        },
        { deviceId, fingerprint, installationId },
        () => args.recordMutationReceipt?.(receipt)
      )
      return db
    }
  )
  notifyPeerMailQueued(db.db)
  return receipt
}
