import * as z from 'zod'
import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  type ProjectMailAcknowledgment
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { PROJECT_PEER_REPLY_KIND } from '../../shared/cross-host-project-sessions/project-mail-reply'
import { PeerMailItem } from '../../shared/rpc-contract/orchestration/orchestration-peer-mail-params'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { RpcContext } from '../runtime/rpc/core'
import { withDboxProjectReplyAuthority } from './project-dbox-reply-authority'
import { admitProjectPeerReplyReturn } from './project-peer-reply-return'
import { pairingFor } from './project-session-listener-registry'

const ProjectMailReturns = lazyZodSchema(() =>
  z.strictObject({
    installationId: z.string().min(1).max(256),
    items: z
      .array(PeerMailItem.extend({ kind: z.literal(PROJECT_PEER_REPLY_KIND) }))
      .max(PROJECT_MAIL_ACK_MAX_ITEMS)
  })
)

export async function acceptProjectMailReturns(
  ctx: RpcContext,
  input: unknown
): Promise<ProjectMailAcknowledgment[]> {
  const parsed = ProjectMailReturns.safeParse(input)
  if (!parsed.success) {
    return []
  }
  let pairing: ReturnType<typeof pairingFor>
  try {
    pairing = pairingFor(ctx)
  } catch {
    return []
  }
  const acknowledgments: ProjectMailAcknowledgment[] = []
  const assertCurrent = () => {
    ctx.signal?.throwIfAborted()
    ctx.connectionSignal?.throwIfAborted()
  }
  for (const item of parsed.data.items) {
    assertCurrent()
    acknowledgments.push(
      await admitProjectPeerReplyReturn({
        runtime: ctx.runtime,
        item,
        pairing: {
          deviceId: pairing.deviceId,
          fingerprint: pairing.fingerprint,
          installationId: parsed.data.installationId
        },
        withCurrent: async (thread, commit) => {
          try {
            return await withDboxProjectReplyAuthority(ctx.runtime, thread, ({ to, runId }) => {
              assertCurrent()
              return commit({ kind: 'store', to, runId })
            })
          } catch (error) {
            if (
              !(error instanceof OrchestrationError) ||
              ![
                'project_mail_scope_changed',
                'project_not_found',
                'remote_runtime_unavailable'
              ].includes(error.code)
            ) {
              throw error
            }
            assertCurrent()
            return commit({ kind: 'rejected', reason: 'project_out_of_scope' })
          }
        }
      })
    )
  }
  return acknowledgments
}
