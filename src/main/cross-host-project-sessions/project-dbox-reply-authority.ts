import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { sameProjectMailPairing } from './project-client-mail-store'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace,
  readProjectMailRecipient
} from './project-mail-current-workspace'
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
      if (
        runtime.getOrchestrationDb() !== db ||
        !sameProjectMailPairing(target, thread.pairing) ||
        target.grantRevision !== grantRevision ||
        target.miniMemberRef !== mini.memberRef
      ) {
        throw new OrchestrationError(
          'project_mail_scope_changed',
          'The project mail grant changed.',
          { effectsApplied: false }
        )
      }
      const recipient = readProjectMailRecipient(runtime, db, dbox.address)
      if (
        recipient.kind !== 'recipient' ||
        currentProjectMailMemberRef(runtime, prepared, recipient) !== dbox.memberRef
      ) {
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
