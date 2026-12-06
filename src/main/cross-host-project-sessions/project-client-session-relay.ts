import { randomUUID } from 'node:crypto'
import * as z from 'zod'
import { projectGroupingCatalogSchema } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import {
  PROJECT_SESSION_LEASE_MS,
  ProjectClientPullReplySchema,
  type ProjectClientPull
} from '../../shared/cross-host-project-sessions/project-session-pull'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../shared/orchestration/orchestration-runtime-capabilities'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import {
  buildProjectClientSessionSnapshot,
  projectClientSessionMatches
} from './project-client-session-snapshot'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import { ProjectSessionGrantStore } from './project-session-grant-store'
import { projectSessionSnapshotDigest } from './project-session-snapshot-digest'

const REFRESH_MS = PROJECT_SESSION_LEASE_MS / 3

const RemoteStatus = lazyZodSchema(() =>
  z.object({ orchestrationProjectSessionPull: z.literal(true) })
)
const RemoteCatalog = lazyZodSchema(() =>
  projectGroupingCatalogSchema.extend({
    listenerToken: z.string().min(1).max(256),
    projectSetHash: z.string().regex(/^[A-Za-z0-9_-]{43}$/)
  })
)
const PullResult = lazyZodSchema(() => z.object({ projectSessions: ProjectClientPullReplySchema }))

type SnapshotAccepted = Extract<z.infer<typeof ProjectClientPullReplySchema>, { kind: 'accepted' }>
type Publisher = {
  instanceId: string
  pairingRevision?: number
  listenerToken?: string
  snapshotSeq: number
  accepted?: SnapshotAccepted
  running?: AbortController
  readyWhileRunning?: boolean
  refresh?: ReturnType<typeof setTimeout>
}

const relays = new WeakMap<OrcaRuntimeService, ProjectClientSessionRelay>()

export function startProjectClientSessionRelay(
  runtime: OrcaRuntimeService,
  transport: OrchestrationEnvironmentTransport
): void {
  if (!relays.has(runtime)) {
    const relay = new ProjectClientSessionRelay(runtime, transport)
    relays.set(runtime, relay)
    relay.start()
  }
}

export function wakeProjectClientSessionRelay(runtime: OrcaRuntimeService, environmentId: string) {
  relays.get(runtime)?.wake(environmentId)
}

class ProjectClientSessionRelay {
  private readonly publishers = new Map<string, Publisher>()

  constructor(
    private readonly runtime: OrcaRuntimeService,
    private readonly transport: OrchestrationEnvironmentTransport
  ) {}

  start(): void {
    this.transport.onEnvironmentReady?.((id) => {
      const publisher = this.publishers.get(id)
      if (publisher?.running) {
        publisher.readyWhileRunning = true
        return
      }
      this.wake(id)
    })
    this.transport.onEnvironmentRemoved?.((id) => this.remove(id))
    void this.transport
      .list?.()
      .then((servers) => {
        for (const { environmentId } of servers) {
          if (!this.publishers.has(environmentId)) {
            this.wake(environmentId)
          }
        }
      })
      .catch(() => undefined)
  }

  wake(id: string): void {
    const publisher = this.publishers.get(id) ?? { instanceId: randomUUID(), snapshotSeq: 0 }
    clearTimeout(publisher.refresh)
    publisher.running?.abort()
    const attempt = new AbortController()
    publisher.running = attempt
    publisher.readyWhileRunning = false
    this.publishers.set(id, publisher)

    void this.publish(id, publisher, attempt.signal)
      .catch(() => false)
      .then((renew) => {
        if (attempt.signal.aborted) {
          return
        }
        publisher.running = undefined
        if (publisher.readyWhileRunning) {
          this.wake(id)
        } else if (renew) {
          publisher.refresh = setTimeout(() => this.wake(id), REFRESH_MS)
          publisher.refresh.unref()
        } else {
          this.publishers.delete(id)
        }
      })
  }

  private remove(id: string): void {
    const publisher = this.publishers.get(id)
    this.publishers.delete(id)
    clearTimeout(publisher?.refresh)
    publisher?.running?.abort()
  }

  private async publish(id: string, publisher: Publisher, signal: AbortSignal): Promise<boolean> {
    const store = this.runtime.requireStore()
    const profileDirectory = store.getProfileStorageDirectory?.()
    if (!profileDirectory) {
      return false
    }
    const server = await this.transport.resolve(id)
    if (
      server.environmentId !== id ||
      server.sharedHost ||
      server.pairingRevision === undefined ||
      !server.homePeerFingerprint
    ) {
      return false
    }

    const binding = {
      serverFingerprint: server.peerFingerprint,
      pairingFingerprint: server.homePeerFingerprint,
      pairingRevision: server.pairingRevision
    }
    const grants = new ProjectSessionGrantStore(profileDirectory)
    const grant = await grants.get(binding)
    if (!grant.enabled && grant.pendingRevokeRevision === null) {
      return false
    }
    if (publisher.pairingRevision !== server.pairingRevision) {
      publisher.instanceId = randomUUID()
      publisher.pairingRevision = server.pairingRevision
      publisher.listenerToken = undefined
      publisher.accepted = undefined
      publisher.snapshotSeq = 0
    }

    const connection = await this.transport.acquireReady?.(id, binding.pairingRevision)
    if (!connection || !('call' in connection) || signal.aborted) {
      return false
    }
    const status = await connection.call('status.get', undefined, undefined, undefined, { signal })
    if (!status.ok || !RemoteStatus.safeParse(status.result).success) {
      return false
    }
    const installationId = await readStoreInstallationId(null, profileDirectory)
    if (!installationId || signal.aborted) {
      return false
    }
    const identity = { installationId, instanceId: publisher.instanceId }
    const catalogReply = await connection.call(
      'projectSessions.getProjectCatalog',
      identity,
      undefined,
      undefined,
      { signal }
    )
    if (!catalogReply.ok) {
      return false
    }
    const remote = RemoteCatalog.parse(catalogReply.result)
    if (remote.listenerToken !== publisher.listenerToken) {
      publisher.listenerToken = remote.listenerToken
      publisher.accepted = undefined
      publisher.snapshotSeq = 0
    }

    const pull = async (projectSessions: ProjectClientPull, catalogHash?: string) => {
      const reply = await connection.call(
        'orchestration.peerMailPull',
        { waitMs: 0, projectSessions },
        undefined,
        { orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION },
        {
          signal,
          prepareGuard: async () => {
            const current = await grants.get(binding)
            return () => {
              if (
                signal.aborted ||
                this.runtime.requireStore() !== store ||
                current.revision !== grant.revision ||
                current.pendingRevokeRevision !== grant.pendingRevokeRevision ||
                (catalogHash !== undefined &&
                  readOwnProjectSessionCatalogVersion(this.runtime).projectSetHash !== catalogHash)
              ) {
                throw new Error('Project session authorization or catalog changed before publish.')
              }
            }
          }
        }
      )
      return reply.ok ? PullResult.parse(reply.result).projectSessions : null
    }

    if (grant.pendingRevokeRevision !== null) {
      const revoked = await pull({
        ...identity,
        kind: 'revoke',
        listenerToken: remote.listenerToken,
        grantRevision: grant.pendingRevokeRevision
      })
      if (
        !signal.aborted &&
        revoked?.kind === 'revoked' &&
        revoked.listenerToken === remote.listenerToken &&
        revoked.grantRevision === grant.pendingRevokeRevision &&
        (await grants.confirmRevocation(binding, revoked.grantRevision))
      ) {
        publisher.accepted = undefined
        if (grant.enabled) {
          this.wake(id)
        }
      }
      return false
    }

    const local = readOwnProjectSessionCatalogVersion(this.runtime)
    const projectMatches = projectClientSessionMatches(remote, local)
    const workspaces = projectMatches.size
      ? (await this.runtime.getWorktreePs(Number.MAX_SAFE_INTEGER)).worktrees
      : []
    const { sessions, moreSessions } = buildProjectClientSessionSnapshot(projectMatches, workspaces)
    const digest = projectSessionSnapshotDigest(sessions, moreSessions)
    const version = {
      listenerToken: remote.listenerToken,
      grantRevision: grant.revision,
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
    const accepted = await pull(
      canOmit
        ? { ...identity, ...version, kind: 'unchanged' }
        : { ...identity, ...version, kind: 'snapshot', sessions, moreSessions },
      local.projectSetHash
    )
    if (accepted?.kind === 'resync') {
      publisher.accepted = undefined
      return true
    }
    if (
      signal.aborted ||
      accepted?.kind !== 'accepted' ||
      accepted.listenerToken !== version.listenerToken ||
      accepted.grantRevision !== version.grantRevision ||
      accepted.projectSetHash !== version.projectSetHash ||
      accepted.snapshotSeq !== version.snapshotSeq ||
      accepted.digest !== version.digest
    ) {
      return false
    }
    publisher.accepted = accepted
    return true
  }
}
