import { randomUUID } from 'node:crypto'
import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import type { ProjectMailScopeVerdict } from '../../shared/cross-host-project-sessions/project-mail-scope'
import type {
  ProjectClientPull,
  ProjectClientPullReply
} from '../../shared/cross-host-project-sessions/project-session-pull'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { ReadyOrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { createProjectClientMailRelay } from './project-client-mail-relay'
import type { ProjectClientMailPairing } from './project-client-mail-receipts'
import { checkProjectClientMailScope } from './project-client-mail-scope'
import { ProjectClientPublisherCatalog } from './project-client-publisher-catalog'
import {
  bindProjectClientSessionPull,
  type sendProjectClientSessionPull
} from './project-client-session-pull'
import type {
  ProjectSessionGrant,
  ProjectSessionGrantBinding,
  ProjectSessionGrantStore
} from './project-session-grant-store'
import { projectSessionSnapshotDigest } from './project-session-snapshot-digest'

export type ProjectSessionPublisherState = {
  instanceId: string
  catalog: ProjectClientPublisherCatalog
  profileDirectory?: string
  needsResync?: boolean
  scopeChecks?: ProjectMailBinding[]
  pairingRevision?: number
  listenerToken?: string
  snapshotSeq: number
  accepted?: Extract<ProjectClientPullReply, { kind: 'accepted' }>
  readyWhileRunning?: boolean
}

export function resetPublisherForPairing(
  publisher: ProjectSessionPublisherState,
  pairingRevision: number,
  profileDirectory: string
): void {
  if (
    publisher.pairingRevision === pairingRevision &&
    publisher.profileDirectory === profileDirectory
  ) {
    return
  }
  publisher.profileDirectory = profileDirectory
  publisher.catalog = new ProjectClientPublisherCatalog()
  publisher.needsResync = false
  publisher.scopeChecks = undefined
  publisher.instanceId = randomUUID()
  publisher.pairingRevision = pairingRevision
  publisher.listenerToken = undefined
  publisher.accepted = undefined
  publisher.snapshotSeq = 0
}

type SnapshotPublisher = {
  catalog: ProjectClientPublisherCatalog
  snapshotSeq: number
  accepted?: Extract<ProjectClientPullReply, { kind: 'accepted' }>
  scopeChecks?: ProjectMailBinding[]
}

export async function publishProjectClientSnapshot(options: {
  runtime: OrcaRuntimeService
  publisher: SnapshotPublisher
  remote: NonNullable<Awaited<ReturnType<ProjectClientPublisherCatalog['readRemote']>>>
  identity: { installationId: string; instanceId: string }
  activity: AbortSignal
  signal: AbortSignal
  grantRevision: number
  capabilities: { mail: boolean; pty?: true; scope?: true }
  pull: (
    action: ProjectClientPull,
    catalogHash: string,
    verdicts?: readonly ProjectMailScopeVerdict[]
  ) => ReturnType<typeof sendProjectClientSessionPull>
}) {
  const {
    runtime,
    publisher,
    remote,
    identity,
    activity,
    signal,
    grantRevision,
    capabilities,
    pull
  } = options
  const takesPtyMail = (capabilities.mail && capabilities.pty) || undefined
  const { sessions, moreSessions, catalogHash, matches } = await publisher.catalog.readSnapshot(
    runtime,
    remote,
    {
      pty: takesPtyMail === true,
      getActivitySignal: () => activity
    }
  )
  const digest = projectSessionSnapshotDigest(sessions, moreSessions, takesPtyMail)
  const version = {
    listenerToken: remote.listenerToken,
    grantRevision,
    projectSetHash: remote.projectSetHash,
    snapshotSeq: ++publisher.snapshotSeq,
    digest
  }
  const latest = publisher.accepted
  const canOmit =
    latest?.listenerToken === version.listenerToken &&
    latest.projectSetHash === version.projectSetHash &&
    latest.grantRevision === version.grantRevision &&
    latest.digest === version.digest
  const scopeVerdicts =
    capabilities.scope && capabilities.mail
      ? await checkProjectClientMailScope(
          runtime,
          publisher.scopeChecks ?? [],
          matches,
          grantRevision,
          signal
        )
      : undefined
  const received = await pull(
    canOmit
      ? { ...identity, ...version, kind: 'unchanged' }
      : { ...identity, ...version, kind: 'snapshot', sessions, moreSessions, takesPtyMail },
    catalogHash,
    scopeVerdicts
  )
  if (!received) {
    return null
  }
  const accepted = received.projectSessions
  if (accepted.kind !== 'accepted') {
    return { kind: accepted.kind }
  }
  if (
    signal.aborted ||
    accepted.listenerToken !== version.listenerToken ||
    accepted.grantRevision !== version.grantRevision ||
    accepted.projectSetHash !== version.projectSetHash ||
    accepted.snapshotSeq !== version.snapshotSeq ||
    accepted.digest !== version.digest
  ) {
    return null
  }
  return { kind: 'accepted' as const, accepted, received, version }
}

export async function publishProjectClientRevocation(args: {
  identity: { installationId: string; instanceId: string }
  listenerToken: string
  grantRevision: number
  binding: ProjectSessionGrantBinding
  grants: ProjectSessionGrantStore
  signal: AbortSignal
  pull: ReturnType<typeof bindProjectClientSessionPull>
}): Promise<boolean> {
  const response = await args.pull({
    ...args.identity,
    kind: 'revoke',
    listenerToken: args.listenerToken,
    grantRevision: args.grantRevision
  })
  const revoked = response?.projectSessions
  return (
    !args.signal.aborted &&
    revoked?.kind === 'revoked' &&
    revoked.listenerToken === args.listenerToken &&
    revoked.grantRevision === args.grantRevision &&
    (await args.grants.confirmRevocation(args.binding, revoked.grantRevision))
  )
}

export async function runConnectedProjectSessionSync(args: {
  runtime: OrcaRuntimeService
  publisher: ProjectSessionPublisherState
  connection: ReadyOrchestrationEnvironmentTransport
  pairing: ProjectClientMailPairing
  binding: ProjectSessionGrantBinding
  grants: ProjectSessionGrantStore
  grant: ProjectSessionGrant
  installationId: string
  activity: AbortSignal
  signal: AbortSignal
  isCurrent: () => boolean
  serializeReplies: (operation: () => Promise<void>) => Promise<void>
  wake: () => void
}): Promise<boolean> {
  const { runtime, publisher, connection, pairing, binding, grants, grant, signal, isCurrent } =
    args
  const capabilities = await publisher.catalog.readSupport(connection, signal)
  if (!capabilities) {
    return capabilities === undefined && isCurrent()
  }
  const mail =
    capabilities.orchestrationProjectSessionMail && connection.isCurrent?.()
      ? createProjectClientMailRelay({
          runtime,
          connection,
          pairing,
          installationId: args.installationId,
          signal,
          serializeReplies: args.serializeReplies
        })
      : undefined
  await mail?.flush()
  if (!grant.enabled && grant.pendingRevokeRevision === null) {
    return mail?.owesAcknowledgment() === true && isCurrent()
  }
  const identity = { installationId: args.installationId, instanceId: publisher.instanceId }
  const remote = await publisher.catalog.readRemote(connection, identity, signal)
  if (!remote) {
    return isCurrent()
  }
  if (remote.listenerToken !== publisher.listenerToken) {
    publisher.listenerToken = remote.listenerToken
    publisher.scopeChecks = undefined
    publisher.accepted = undefined
    publisher.snapshotSeq = 0
  }
  const pull = bindProjectClientSessionPull(connection, {
    runtime,
    isCurrent,
    grants,
    binding,
    grant,
    signal,
    takesMail: mail !== undefined
  })
  if (grant.pendingRevokeRevision !== null) {
    const confirmed = await publishProjectClientRevocation({
      identity,
      listenerToken: remote.listenerToken,
      grantRevision: grant.pendingRevokeRevision,
      binding,
      grants,
      signal,
      pull
    })
    if (confirmed) {
      publisher.accepted = undefined
      if (grant.enabled) {
        args.wake()
      }
      return mail?.owesAcknowledgment() === true && isCurrent()
    }
    return isCurrent()
  }
  const snapshot = await publishProjectClientSnapshot({
    runtime,
    publisher,
    remote,
    identity,
    activity: args.activity,
    signal,
    grantRevision: grant.revision,
    capabilities: {
      mail: mail !== undefined,
      pty: capabilities.orchestrationProjectSessionPty,
      scope: capabilities.orchestrationProjectMailScope
    },
    pull
  })
  if (snapshot?.kind === 'resync') {
    publisher.accepted = undefined
    publisher.catalog.invalidateRemote()
    publisher.scopeChecks = undefined
    if (!publisher.needsResync && isCurrent()) {
      publisher.needsResync = true
      publisher.readyWhileRunning = true
    }
    return isCurrent()
  }
  if (snapshot?.kind !== 'accepted') {
    return isCurrent()
  }
  publisher.needsResync = false
  publisher.accepted = snapshot.accepted
  publisher.catalog.extendRemoteLease(remote)
  publisher.scopeChecks = snapshot.received.projectMailScopeChecks
  await mail?.exchange(snapshot.received.projectMailItems, remote, snapshot.version.grantRevision)
  return isCurrent()
}
