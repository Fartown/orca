import { isProjectMailTerminalAddress } from '../../shared/cross-host-project-sessions/project-mail-address'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { sameProjectMailPairing } from './project-client-mail-store'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace,
  readProjectMailRecipient
} from './project-mail-current-workspace'
import { projectMailRejectionError } from './project-mail-delivery-notice'
import type { ProjectReplyThread } from './project-reply-thread'
import { withProjectClientMailTarget } from './project-session-visibility'

export async function withDboxProjectReplyAuthority<T>(
  runtime: OrcaRuntimeService,
  thread: Extract<ProjectReplyThread, { side: 'dbox' }>,
  commit: (
    recipient: Extract<ReturnType<typeof readProjectMailRecipient>, { kind: 'recipient' }>
  ) => T
): Promise<T> {
  const db = runtime.getOrchestrationDb()
  const { dbox, mini, grantRevision } = thread.binding
  const prepared = await prepareProjectMailWorkspace(runtime, db, dbox.address)
  return withProjectClientMailTarget(
    runtime,
    {
      installationId: thread.pairing.installationId,
      address: mini.address,
      dboxMemberRef: dbox.memberRef
    },
    (target) => {
      if (runtime.getOrchestrationDb() !== db) {
        throw new OrchestrationError('runtime_unavailable', 'The project mail profile changed.', {
          effectsApplied: false
        })
      }
      if (
        !sameProjectMailPairing(target, thread.pairing) ||
        target.grantRevision !== grantRevision
      ) {
        throw projectMailRejectionError('unauthorized')
      }
      if (target.miniMemberRef !== mini.memberRef) {
        throw projectMailRejectionError('project_out_of_scope')
      }
      if (
        !target.takesPtyMail &&
        (isProjectMailTerminalAddress(dbox.address) || isProjectMailTerminalAddress(mini.address))
      ) {
        throw new OrchestrationError(
          'capability_unsupported',
          'The paired client needs an update to carry this terminal project reply.',
          { effectsApplied: false }
        )
      }
      if (mini.orcaSessionId !== undefined && target.orcaSessionId === undefined) {
        throw new OrchestrationError(
          'runtime_unavailable',
          'The project recipient terminal agent could not be verified.',
          { effectsApplied: false }
        )
      }
      if (mini.orcaSessionId !== undefined && target.orcaSessionId !== mini.orcaSessionId) {
        throw new OrchestrationError(
          'project_mail_recipient_gone',
          'The project recipient terminal now has another agent.',
          { effectsApplied: false }
        )
      }
      const recipient = readProjectMailRecipient(runtime, db, dbox.address, dbox.orcaSessionId)
      if (recipient.kind === 'rejected') {
        throw new OrchestrationError(
          recipient.reason === 'managed_worker'
            ? 'project_mail_managed_worker'
            : 'project_mail_recipient_gone',
          'The project mail recipient no longer has an available mailbox.',
          { effectsApplied: false }
        )
      }
      if (currentProjectMailMemberRef(runtime, prepared, recipient) !== dbox.memberRef) {
        throw new OrchestrationError(
          'project_mail_scope_changed',
          'The project mail workspace changed.',
          { effectsApplied: false }
        )
      }
      return commit(recipient)
    }
  )
}
