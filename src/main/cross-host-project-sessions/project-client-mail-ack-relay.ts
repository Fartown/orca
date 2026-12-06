import * as z from 'zod'
import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  ProjectMailAcknowledgmentSchema,
  type ProjectMailAcknowledgment
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../shared/orchestration/orchestration-runtime-capabilities'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { ReadyOrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import {
  confirmProjectClientMailAcknowledgments,
  pendingProjectClientMailAcknowledgments,
  type ProjectClientMailPairing
} from './project-client-mail-receipts'

const ConfirmedProjectMail = lazyZodSchema(() =>
  z.object({
    projectMailAcknowledgments: z
      .array(ProjectMailAcknowledgmentSchema)
      .max(PROJECT_MAIL_ACK_MAX_ITEMS)
  })
)

function receiptIdentity({ conversationId, messageId, sequence }: ProjectMailAcknowledgment) {
  return JSON.stringify([conversationId, messageId, sequence])
}

export async function relayProjectClientMailAcknowledgments(args: {
  db: OrchestrationDb
  connection: ReadyOrchestrationEnvironmentTransport
  pairing: ProjectClientMailPairing
  installationId: string
  signal: AbortSignal
  assertCurrent: () => void
}): Promise<boolean> {
  const { db, connection, pairing, installationId, signal, assertCurrent } = args
  assertCurrent()
  const acknowledgments = pendingProjectClientMailAcknowledgments(db, pairing)
  if (acknowledgments.length === 0) {
    return true
  }
  const response = await connection.call(
    'orchestration.peerMailAck',
    { acknowledgments: [], projectMail: { installationId, acknowledgments } },
    undefined,
    { orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION },
    { signal, prepareGuard: async () => assertCurrent }
  )
  if (!response.ok || signal.aborted) {
    return false
  }
  const parsed = ConfirmedProjectMail.safeParse(response.result)
  if (!parsed.success) {
    return false
  }
  assertCurrent()
  const sent = new Set(acknowledgments.map(receiptIdentity))
  confirmProjectClientMailAcknowledgments(
    db,
    pairing,
    parsed.data.projectMailAcknowledgments.filter((receipt) => sent.has(receiptIdentity(receipt)))
  )
  return true
}
