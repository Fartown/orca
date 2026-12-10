import { isProjectMailAddress } from '../../shared/cross-host-project-sessions/project-mail-address'
import { projectMailConversationId } from '../../shared/cross-host-project-sessions/project-mail-binding'
import type { ProjectMailQueuedReceipt } from '../../shared/cross-host-project-sessions/project-mail-receipt'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  peerMailMessageId,
  peerMailSender,
  peerMailSenderLabel
} from '../runtime/orchestration/federation/peer-mail/peer-mail-delivery'
import { notifyPeerMailQueued } from '../runtime/orchestration/federation/peer-mail/peer-mail-waiters'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  enqueueProjectClientFirstMail,
  type ProjectClientFirstMail
} from './project-client-mail-store'
import {
  requireProjectMailCaller,
  sameProjectMailCaller,
  type ProjectMailCallerInput
} from './project-mail-caller'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace
} from './project-mail-current-workspace'
import { withProjectMailRejectionNotice } from './project-mail-delivery-notice'
import { withProjectClientMailTarget } from './project-session-visibility'

export async function sendProjectClientFirstMail(args: {
  runtime: OrcaRuntimeService
  caller: ProjectMailCallerInput
  installationId: string
  to: string
  content: Pick<ProjectClientFirstMail, 'subject' | 'body' | 'type' | 'priority'>
  orchestrationMutation?: Parameters<typeof peerMailMessageId>[0]
  recordMutationReceipt?: (receipt: unknown) => void
  signal?: AbortSignal
}) {
  const { runtime, to } = args
  if (!isProjectMailAddress(to)) {
    throw new OrchestrationError(
      'invalid_argument',
      'Choose the address from the shared project session list.',
      { effectsApplied: false }
    )
  }

  const profile = runtime.requireStore()
  const db = runtime.getOrchestrationDb()
  const caller = requireProjectMailCaller(runtime, db, args.caller)
  const address = caller.to
  const id = peerMailMessageId(args.orchestrationMutation)
  const receipt = {
    message: { id, to },
    conversationId: projectMailConversationId(id),
    client: args.installationId,
    delivery: 'queued'
  } satisfies ProjectMailQueuedReceipt & { message: { to: string }; client: string }
  const assertCurrent = () => {
    args.signal?.throwIfAborted()
    if (runtime.requireStore() !== profile || runtime.getOrchestrationDb() !== db) {
      throw new OrchestrationError('runtime_unavailable', 'The sending profile changed.', {
        effectsApplied: false
      })
    }
    const current = requireProjectMailCaller(runtime, db, args.caller)
    if (!sameProjectMailCaller(caller, current)) {
      throw new OrchestrationError(
        'project_mail_caller_required',
        'The sending session no longer owns its project mailbox.',
        { effectsApplied: false }
      )
    }
    return current
  }
  await withProjectMailRejectionNotice(
    {
      runtime,
      db,
      to: caller.to,
      resolveTarget: () => {
        const current = assertCurrent()
        return { to: current.mailboxTo, runId: current.runId }
      },
      subject: args.content.subject,
      messageId: id,
      rootMessageId: id,
      assertCurrent
    },
    async () => {
      const workspace = await prepareProjectMailWorkspace(runtime, db, address)
      const dboxMemberRef = currentProjectMailMemberRef(runtime, workspace, assertCurrent())
      if (!dboxMemberRef) {
        throw new OrchestrationError(
          'project_not_found',
          'The sending workspace is outside the current project catalog.',
          { effectsApplied: false }
        )
      }
      await withProjectClientMailTarget(
        runtime,
        { installationId: args.installationId, address: to, dboxMemberRef },
        ({
          deviceId,
          fingerprint,
          installationId,
          grantRevision,
          miniMemberRef,
          orcaSessionId,
          takesPtyMail
        }) => {
          if (currentProjectMailMemberRef(runtime, workspace, assertCurrent()) !== dboxMemberRef) {
            throw new OrchestrationError(
              'project_mail_scope_changed',
              'The sending session changed projects.',
              { effectsApplied: false }
            )
          }
          if (caller.terminal && !takesPtyMail) {
            throw new OrchestrationError(
              'capability_unsupported',
              'This paired client needs an update to receive project mail from a terminal.',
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
                dbox: {
                  memberRef: dboxMemberRef,
                  address,
                  orcaSessionId: caller.terminal?.orcaSessionId
                },
                mini: { memberRef: miniMemberRef, address: to, orcaSessionId }
              },
              senderLabel: peerMailSenderLabel(runtime, address),
              sender: peerMailSender(runtime, address)
            },
            { deviceId, fingerprint, installationId },
            () => args.recordMutationReceipt?.(receipt)
          )
        }
      )
    }
  )
  notifyPeerMailQueued(db.db)
  return receipt
}
