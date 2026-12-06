import * as z from 'zod'
import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  ProjectMailAcknowledgmentSchema
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { RpcContext } from '../runtime/rpc/core'
import { acknowledgeProjectClientMail } from './project-client-mail-queue'
import { pairingFor } from './project-session-listener-registry'

const ProjectAcknowledgments = lazyZodSchema(() =>
  z.strictObject({
    installationId: z.string().min(1).max(256),
    acknowledgments: z.array(ProjectMailAcknowledgmentSchema).max(PROJECT_MAIL_ACK_MAX_ITEMS)
  })
)

export function acceptProjectMailAcknowledgments(ctx: RpcContext, input: unknown) {
  const parsed = ProjectAcknowledgments.safeParse(input)
  if (!parsed.success || !parsed.data.acknowledgments.length) {
    return []
  }
  let pairing: ReturnType<typeof pairingFor>
  try {
    pairing = pairingFor(ctx)
  } catch {
    return []
  }
  const { acknowledgments, notices } = acknowledgeProjectClientMail(
    ctx.runtime.getOrchestrationDb(),
    {
      deviceId: pairing.deviceId,
      fingerprint: pairing.fingerprint,
      installationId: parsed.data.installationId
    },
    parsed.data.acknowledgments
  )
  for (const notice of notices) {
    ctx.runtime.notifyMessageArrived(notice.to_handle, notice.type)
  }
  return acknowledgments
}
