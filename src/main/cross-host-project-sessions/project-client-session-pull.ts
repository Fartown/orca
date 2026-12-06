import * as z from 'zod'
import {
  ProjectClientPullReplySchema,
  type ProjectClientPull
} from '../../shared/cross-host-project-sessions/project-session-pull'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../shared/orchestration/orchestration-runtime-capabilities'
import type { RuntimeRequestGuard } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { ReadyOrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { PROJECT_MAIL_WAIT_MS } from './project-client-mail-relay'

const PullResult = lazyZodSchema(() =>
  z.object({
    projectSessions: ProjectClientPullReplySchema,
    projectMailItems: z.unknown().optional()
  })
)

export async function sendProjectClientSessionPull(
  connection: ReadyOrchestrationEnvironmentTransport,
  projectSessions: ProjectClientPull,
  args: { takesMail: boolean; signal: AbortSignal; prepareGuard: RuntimeRequestGuard }
) {
  const carriesMail = args.takesMail && projectSessions.kind !== 'revoke'
  const reply = await connection.call(
    'orchestration.peerMailPull',
    {
      waitMs: carriesMail ? PROJECT_MAIL_WAIT_MS : 0,
      projectSessions,
      ...(carriesMail && { projectMail: true })
    },
    carriesMail ? PROJECT_MAIL_WAIT_MS + 12_000 : undefined,
    { orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION },
    { signal: args.signal, prepareGuard: args.prepareGuard }
  )
  return reply.ok ? PullResult.parse(reply.result) : null
}
