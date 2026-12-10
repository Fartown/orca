import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { createProjectClientConnectionGuard } from './project-client-mail-relay'
import type { ProjectClientMailPairing } from './project-client-mail-receipts'
import type { ProjectSessionPublisherState } from './project-client-publish-snapshot'
import { relayProjectClientReplies } from './project-client-reply-relay'
import {
  ProjectSessionGrantStore,
  type ProjectSessionGrant,
  type ProjectSessionGrantBinding
} from './project-session-grant-store'

const REPLY_QUEUE_KEY = 'replies'

export type ResolvedProjectClientSession = {
  store: ReturnType<OrcaRuntimeService['requireStore']>
  profileDirectory: string
  binding: ProjectSessionGrantBinding
  pairing: ProjectClientMailPairing
  grants: ProjectSessionGrantStore
  grant: ProjectSessionGrant | undefined
}

export async function resolveProjectClientSessionContext(
  runtime: OrcaRuntimeService,
  transport: OrchestrationEnvironmentTransport,
  environmentId: string,
  signal: AbortSignal
): Promise<ResolvedProjectClientSession | undefined> {
  if (signal.aborted) {
    return undefined
  }
  const store = runtime.requireStore()
  const profileDirectory = store.getProfileStorageDirectory?.()
  if (!profileDirectory) {
    return undefined
  }
  let server: Awaited<ReturnType<OrchestrationEnvironmentTransport['resolve']>>
  try {
    server = await transport.resolve(environmentId)
  } catch {
    return undefined
  }
  if (
    !server ||
    server.environmentId !== environmentId ||
    server.sharedHost ||
    server.pairingRevision === undefined ||
    !server.homePeerFingerprint ||
    signal.aborted
  ) {
    return undefined
  }
  const binding: ProjectSessionGrantBinding = {
    serverFingerprint: server.peerFingerprint,
    pairingFingerprint: server.homePeerFingerprint,
    pairingRevision: server.pairingRevision
  }
  const grants = new ProjectSessionGrantStore(profileDirectory)
  const grant = await grants.get(binding).catch(() => undefined)
  if (signal.aborted) {
    return undefined
  }
  return {
    store,
    profileDirectory,
    binding,
    pairing: { ...binding, environmentId },
    grants,
    grant
  }
}

export async function flushReadyProjectClientReplies(args: {
  runtime: OrcaRuntimeService
  transport: OrchestrationEnvironmentTransport
  environmentId: string
  publisher: ProjectSessionPublisherState
  signal: AbortSignal
}): Promise<void> {
  const { runtime, transport, environmentId, publisher, signal } = args
  const context = await resolveProjectClientSessionContext(
    runtime,
    transport,
    environmentId,
    signal
  )
  if (
    !context?.grant?.enabled ||
    context.grant.pendingRevokeRevision !== null ||
    publisher.pairingRevision !== context.binding.pairingRevision ||
    publisher.profileDirectory !== context.profileDirectory
  ) {
    return
  }
  const connection = await transport.acquireReady?.(environmentId, context.binding.pairingRevision)
  if (!connection || !('call' in connection) || signal.aborted) {
    return
  }
  const remoteCatalog = publisher.catalog.peekRemote(connection)
  if (!remoteCatalog) {
    return
  }
  const capabilities = await publisher.catalog
    .readSupport(connection, signal)
    .catch(() => undefined)
  if (!capabilities?.orchestrationProjectSessionMail || !connection.isCurrent?.()) {
    return
  }
  const installationId = await readStoreInstallationId(null, context.profileDirectory).catch(
    () => undefined
  )
  if (!installationId || signal.aborted || !connection.isCurrent?.()) {
    return
  }
  const db = runtime.getOrchestrationDb()
  const assertCurrent = createProjectClientConnectionGuard({
    runtime,
    store: context.store,
    db,
    connection,
    signal
  })
  await relayProjectClientReplies({
    runtime,
    db,
    connection,
    pairing: context.pairing,
    installationId,
    signal,
    remoteCatalog,
    assertCurrent
  }).catch(() => undefined)
}

export class ProjectClientReplyFlushQueue {
  private readonly queues = new Map<string, Promise<void>>()
  private pending = false
  private abort = new AbortController()

  serialize(operation: () => Promise<void>): Promise<void> {
    return runKeyedSerializedOperation(this.queues, REPLY_QUEUE_KEY, operation)
  }

  schedule(operation: (signal: AbortSignal) => Promise<void>): void {
    if (this.pending || this.abort.signal.aborted) {
      return
    }
    this.pending = true
    const { signal } = this.abort
    void this.serialize(async () => {
      this.pending = false
      if (!signal.aborted) {
        await operation(signal)
      }
    }).catch(() => undefined)
  }

  dispose(): void {
    this.abort.abort()
  }
}
