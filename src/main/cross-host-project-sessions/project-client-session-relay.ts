import { randomUUID } from 'node:crypto'
import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import {
  PROJECT_SESSION_LEASE_MS,
  type ProjectClientPullReply
} from '../../shared/cross-host-project-sessions/project-session-pull'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { publishProjectClientSnapshot } from './project-client-publish-snapshot'
import {
  createProjectClientMailRelay,
  settleRevokedLocalProjectReplies
} from './project-client-mail-relay'
import { pendingProjectClientMailAcknowledgments } from './project-client-mail-receipts'
import { ProjectClientPublisherCatalog } from './project-client-publisher-catalog'
import { bindProjectClientSessionPull } from './project-client-session-pull'
import { ProjectSessionGrantStore } from './project-session-grant-store'

const REFRESH_MS = PROJECT_SESSION_LEASE_MS / 3

type Publisher = {
  instanceId: string
  catalog: ProjectClientPublisherCatalog
  profileDirectory?: string
  needsResync?: boolean
  scopeChecks?: ProjectMailBinding[]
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
  private activity = new AbortController()

  constructor(
    private readonly runtime: OrcaRuntimeService,
    private readonly transport: OrchestrationEnvironmentTransport
  ) {}

  start(): void {
    this.runtime.onClientEvent?.(
      ({ type }) => {
        if (
          type === 'agentListChanged' ||
          type === 'worktreesChanged' ||
          type === 'workspaceMetadataSet' ||
          type === 'sshStateChanged'
        ) {
          this.activity.abort()
          this.activity = new AbortController()
        }
        if (type === 'reposChanged') {
          queueMicrotask(() => {
            for (const id of this.publishers.keys()) {
              this.wake(id)
            }
          })
        }
      },
      { consumesTerminalSideEffects: false }
    )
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
    const publisher = this.publishers.get(id) ?? {
      instanceId: randomUUID(),
      catalog: new ProjectClientPublisherCatalog(),
      snapshotSeq: 0
    }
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
    const acquire = () => this.transport.acquireReady?.(id, binding.pairingRevision)
    if (!grant) {
      const ready = await acquire()
      return !signal.aborted && !!ready && 'call' in ready && (ready.isCurrent?.() ?? true)
    }
    const revokedThrough = grant.pendingRevokeRevision
    if (revokedThrough !== null && !signal.aborted && this.runtime.requireStore() === store) {
      settleRevokedLocalProjectReplies(this.runtime, pairing, revokedThrough)
    }
    if (
      !grant.enabled &&
      grant.pendingRevokeRevision === null &&
      pendingProjectClientMailAcknowledgments(this.runtime.getOrchestrationDb(), pairing).length ===
        0
    ) {
      return false
    }
    if (
      publisher.pairingRevision !== server.pairingRevision ||
      publisher.profileDirectory !== profileDirectory
    ) {
      publisher.profileDirectory = profileDirectory
      publisher.catalog = new ProjectClientPublisherCatalog()
      publisher.needsResync = false
      publisher.scopeChecks = undefined
      publisher.instanceId = randomUUID()
      publisher.pairingRevision = server.pairingRevision
      publisher.listenerToken = undefined
      publisher.accepted = undefined
      publisher.snapshotSeq = 0
    }

    const connection = await acquire()
    if (!connection || !('call' in connection) || signal.aborted) {
      return false
    }
    const isCurrent = () =>
      !signal.aborted && (connection.isCurrent?.() ?? true) && this.runtime.requireStore() === store
    try {
      const capabilities = await publisher.catalog.readSupport(connection, signal)
      if (!capabilities) {
        return capabilities === undefined && isCurrent()
      }
      const installationId = await readStoreInstallationId(null, profileDirectory)
      if (!installationId || !isCurrent()) {
        return false
      }
      const mail =
        capabilities.orchestrationProjectSessionMail && connection.isCurrent?.()
          ? createProjectClientMailRelay({
              runtime: this.runtime,
              connection,
              pairing,
              installationId,
              signal
            })
          : undefined
      await mail?.flush()
      if (!grant.enabled && grant.pendingRevokeRevision === null) {
        return mail?.owesAcknowledgment() === true && isCurrent()
      }
      const identity = { installationId, instanceId: publisher.instanceId }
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
        runtime: this.runtime,
        isCurrent,
        grants,
        binding,
        grant,
        signal,
        takesMail: mail !== undefined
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

      const snapshot = await publishProjectClientSnapshot({
        runtime: this.runtime,
        publisher,
        remote,
        identity,
        activity: this.activity.signal,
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
      publisher.scopeChecks = snapshot.received.projectMailScopeChecks
      await mail?.exchange(
        snapshot.received.projectMailItems,
        remote,
        snapshot.version.grantRevision
      )
      return isCurrent()
    } catch {
      return isCurrent()
    }
  }
}
