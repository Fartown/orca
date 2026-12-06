import * as z from 'zod'
import {
  ProjectClientPullReplySchema,
  type ProjectClientPull
} from '../../shared/cross-host-project-sessions/project-session-pull'
import {
  ProjectMailScopeChecks,
  type ProjectMailScopeVerdict
} from '../../shared/cross-host-project-sessions/project-mail-scope'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../shared/orchestration/orchestration-runtime-capabilities'
import type { RuntimeRequestGuard } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { ReadyOrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { PROJECT_MAIL_WAIT_MS } from './project-client-mail-relay'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import type {
  ProjectSessionGrantBinding,
  ProjectSessionGrantStore
} from './project-session-grant-store'

const PullResult = lazyZodSchema(() =>
  z.object({
    projectSessions: ProjectClientPullReplySchema,
    projectMailItems: z.unknown().optional(),
    projectMailScopeChecks: ProjectMailScopeChecks.optional().catch(undefined)
  })
)

export async function sendProjectClientSessionPull(
  connection: ReadyOrchestrationEnvironmentTransport,
  projectSessions: ProjectClientPull,
  args: {
    takesMail: boolean
    scopeVerdicts?: readonly ProjectMailScopeVerdict[]
    signal: AbortSignal
    prepareGuard: RuntimeRequestGuard
  }
) {
  const carriesMail = args.takesMail && projectSessions.kind !== 'revoke'
  const reply = await connection.call(
    'orchestration.peerMailPull',
    {
      waitMs: carriesMail ? PROJECT_MAIL_WAIT_MS : 0,
      projectSessions,
      ...(carriesMail && {
        projectMail: true,
        ...(args.scopeVerdicts && { projectMailScope: args.scopeVerdicts })
      })
    },
    carriesMail ? PROJECT_MAIL_WAIT_MS + 12_000 : undefined,
    { orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION },
    { signal: args.signal, prepareGuard: args.prepareGuard }
  )
  return reply.ok ? PullResult.parse(reply.result) : null
}

export function bindProjectClientSessionPull(
  connection: ReadyOrchestrationEnvironmentTransport,
  context: {
    runtime: OrcaRuntimeService
    isCurrent: () => boolean
    grants: ProjectSessionGrantStore
    binding: ProjectSessionGrantBinding
    grant: { revision: number; pendingRevokeRevision: number | null }
    signal: AbortSignal
    takesMail: boolean
  }
) {
  const { runtime, isCurrent, grants, binding, grant, signal, takesMail } = context
  return (
    projectSessions: ProjectClientPull,
    catalogHash?: string,
    scopeVerdicts?: readonly ProjectMailScopeVerdict[]
  ) =>
    sendProjectClientSessionPull(connection, projectSessions, {
      takesMail,
      scopeVerdicts,
      signal,
      prepareGuard: async () => {
        const { grant: current, isCurrent: grantIsCurrent } = await grants.observe(binding)
        return () => {
          if (!grantIsCurrent()) {
            return false
          }
          if (
            !isCurrent() ||
            current.revision !== grant.revision ||
            current.pendingRevokeRevision !== grant.pendingRevokeRevision ||
            (catalogHash !== undefined &&
              readOwnProjectSessionCatalogVersion(runtime).projectSetHash !== catalogHash)
          ) {
            throw new Error('Project session authorization or catalog changed before publish.')
          }
          return true
        }
      }
    })
}
