import { performance } from 'node:perf_hooks'
import type { ProjectGroupingCatalog } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import { PROJECT_SESSION_LEASE_MS } from '../../shared/cross-host-project-sessions/project-session-pull'
import { systemPowerGeneration } from '../power/system-power-lifecycle'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  sameProjectClientMailPairing,
  type ProjectClientMailPairing
} from './project-client-mail-receipts'
import { projectClientSessionMatches } from './project-client-session-snapshot'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace,
  readProjectMailRecipient
} from './project-mail-current-workspace'
import type { ProjectReplyThread } from './project-reply-thread'
import { readOwnProjectSessionCatalog } from './project-session-catalog'
import { ProjectSessionGrantStore } from './project-session-grant-store'

type MiniReplyAuthority = {
  pairing: ProjectClientMailPairing
  remoteCatalog: ProjectGroupingCatalog
  grantRevision: number
  isCurrent: () => boolean
  expiresAt: number
}

const authorities = new WeakMap<OrcaRuntimeService, Map<string, MiniReplyAuthority>>()

export function rememberMiniProjectReplyAuthority(
  runtime: OrcaRuntimeService,
  args: Omit<MiniReplyAuthority, 'expiresAt'>
): void {
  let active = authorities.get(runtime)
  if (!active) {
    active = new Map()
    authorities.set(runtime, active)
  }
  const powerGeneration = systemPowerGeneration()
  active.set(args.pairing.environmentId, {
    ...args,
    isCurrent: () => powerGeneration === systemPowerGeneration() && args.isCurrent(),
    expiresAt: performance.now() + PROJECT_SESSION_LEASE_MS
  })
}

export async function withMiniProjectReplyAuthority<T>(
  runtime: OrcaRuntimeService,
  thread: Extract<ProjectReplyThread, { side: 'mini' }>,
  commit: (
    recipient: Extract<ReturnType<typeof readProjectMailRecipient>, { kind: 'recipient' }>
  ) => T
): Promise<T> {
  const profile = runtime.requireStore()
  const profileDirectory = profile.getProfileStorageDirectory?.()
  const db = runtime.getOrchestrationDb()
  const { dbox, mini, grantRevision } = thread.binding
  const offline = () =>
    new OrchestrationError(
      'remote_runtime_unavailable',
      'The project mail server is offline or no longer authorized.',
      { effectsApplied: false }
    )
  if (!profileDirectory) {
    throw offline()
  }
  const requireAuthority = () => {
    const current = authorities.get(runtime)?.get(thread.pairing.environmentId)
    if (
      !current ||
      current.expiresAt <= performance.now() ||
      !current.isCurrent() ||
      runtime.requireStore() !== profile ||
      runtime.getOrchestrationDb() !== db ||
      !sameProjectClientMailPairing(current.pairing, thread.pairing) ||
      current.grantRevision !== grantRevision
    ) {
      throw offline()
    }
    return current
  }
  requireAuthority()
  const prepared = await prepareProjectMailWorkspace(runtime, db, mini.address)
  const grants = new ProjectSessionGrantStore(profileDirectory)
  return grants.withCurrent(thread.pairing, (grant) => {
    const current = requireAuthority()
    if (
      !grant.enabled ||
      grant.pendingRevokeRevision !== null ||
      grant.revision !== grantRevision
    ) {
      throw offline()
    }
    const recipient = readProjectMailRecipient(runtime, db, mini.address, mini.orcaSessionId)
    if (
      recipient.kind !== 'recipient' ||
      currentProjectMailMemberRef(runtime, prepared, recipient) !== mini.memberRef ||
      !projectClientSessionMatches(current.remoteCatalog, readOwnProjectSessionCatalog(runtime))
        .get(mini.memberRef)
        ?.dboxMatches.some(({ memberRef }) => memberRef === dbox.memberRef)
    ) {
      throw new OrchestrationError(
        'project_mail_scope_changed',
        'The project mail workspace changed.',
        { effectsApplied: false }
      )
    }
    return commit(recipient)
  })
}
