import { randomUUID } from 'node:crypto'
import * as z from 'zod'
import { projectGroupingCatalogSchema } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import {
  PROJECT_SESSION_LEASE_MS,
  type ProjectClientPull,
  type ProjectClientPullReply
} from '../../shared/cross-host-project-sessions/project-session-pull'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { createProjectClientMailRelay } from './project-client-mail-relay'
import { pendingProjectClientMailAcknowledgments } from './project-client-mail-receipts'
import {
  buildProjectClientSessionSnapshot,
  projectClientSessionMatches
} from './project-client-session-snapshot'
import { sendProjectClientSessionPull } from './project-client-session-pull'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import { ProjectSessionGrantStore } from './project-session-grant-store'
import { projectSessionSnapshotDigest } from './project-session-snapshot-digest'

const REFRESH_MS = PROJECT_SESSION_LEASE_MS / 3

const RemoteStatus = lazyZodSchema(() =>
  z.object({
    orchestrationProjectSessionPull: z.literal(true),
    orchestrationProjectSessionMail: z.literal(true).optional()
  })
)
const RemoteCatalog = lazyZodSchema(() =>
  projectGroupingCatalogSchema.extend({
    listenerToken: z.string().min(1).max(256),
    projectSetHash: z.string().regex(/^[A-Za-z0-9_-]{43}$/)
  })
)
type Publisher = {
  instanceId: string
  pairingRevision?: number
  listenerToken?: string
  snapshotSeq: number
  accepted?: Extract<ProjectClientPullReply, { kind: 'accepted' }>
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
    const grant = await grants.get(binding).catch(() => undefined)
    const pairing = { ...binding, environmentId: id }
    if (
      (!grant || (!grant.enabled && grant.pendingRevokeRevision === null)) &&
      pendingProjectClientMailAcknowledgments(this.runtime.getOrchestrationDb(), pairing).length ===
        0
    ) {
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
    const isCurrent = () =>
      !signal.aborted && (connection.isCurrent?.() ?? true) && this.runtime.requireStore() === store
    const call = (method: string, params?: unknown) =>
      connection.call(method, params, undefined, undefined, { signal })
    try {
      const status = await call('status.get')
      const capabilities = status.ok ? RemoteStatus.safeParse(status.result) : undefined
      if (!capabilities?.success) {
        return !status.ok && isCurrent()
      }
      const installationId = await readStoreInstallationId(null, profileDirectory)
      if (!installationId || !isCurrent()) {
        return false
      }
      const mail =
        capabilities.data.orchestrationProjectSessionMail && connection.isCurrent?.()
          ? createProjectClientMailRelay({
              runtime: this.runtime,
              connection,
              pairing,
              installationId,
              signal
            })
          : undefined
      await mail?.flush()
      if (!grant || (!grant.enabled && grant.pendingRevokeRevision === null)) {
        return mail?.owesAcknowledgment() === true && isCurrent()
      }
      const identity = { installationId, instanceId: publisher.instanceId }
      const catalogReply = await call('projectSessions.getProjectCatalog', identity)
      if (!catalogReply.ok) {
        return isCurrent()
      }
      const remote = RemoteCatalog.parse(catalogReply.result)
      if (remote.listenerToken !== publisher.listenerToken) {
        publisher.listenerToken = remote.listenerToken
        publisher.accepted = undefined
        publisher.snapshotSeq = 0
      }

      const pull = (projectSessions: ProjectClientPull, catalogHash?: string) =>
        sendProjectClientSessionPull(connection, projectSessions, {
          takesMail: mail !== undefined,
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
                  readOwnProjectSessionCatalogVersion(this.runtime).projectSetHash !== catalogHash)
              ) {
                throw new Error('Project session authorization or catalog changed before publish.')
              }
              return true
            }
          }
        })

      if (grant.pendingRevokeRevision !== null) {
        const response = await pull({
          ...identity,
          kind: 'revoke',
          listenerToken: remote.listenerToken,
          grantRevision: grant.pendingRevokeRevision
        })
        const revoked = response?.projectSessions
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
          return mail?.owesAcknowledgment() === true && isCurrent()
        }
        return isCurrent()
      }

      const local = readOwnProjectSessionCatalogVersion(this.runtime)
      const projectMatches = projectClientSessionMatches(remote, local)
      const workspaces = projectMatches.size
        ? (await this.runtime.getWorktreePs(Number.MAX_SAFE_INTEGER)).worktrees
        : []
      const { sessions, moreSessions } = buildProjectClientSessionSnapshot(
        projectMatches,
        workspaces
      )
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
      const received = await pull(
        canOmit
          ? { ...identity, ...version, kind: 'unchanged' }
          : { ...identity, ...version, kind: 'snapshot', sessions, moreSessions },
        local.projectSetHash
      )
      if (!received) {
        return isCurrent()
      }
      const accepted = received.projectSessions
      if (accepted.kind === 'resync') {
        publisher.accepted = undefined
        return isCurrent()
      }
      if (
        signal.aborted ||
        accepted.kind !== 'accepted' ||
        accepted.listenerToken !== version.listenerToken ||
        accepted.grantRevision !== version.grantRevision ||
        accepted.projectSetHash !== version.projectSetHash ||
        accepted.snapshotSeq !== version.snapshotSeq ||
        accepted.digest !== version.digest
      ) {
        return false
      }
      publisher.accepted = accepted
      await mail?.exchange(received.projectMailItems, remote, version.grantRevision)
      return isCurrent()
    } catch {
      return isCurrent()
    }
  }
}
