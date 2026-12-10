import { randomUUID } from 'node:crypto'
import { PROJECT_SESSION_LEASE_MS } from '../../shared/cross-host-project-sessions/project-session-pull'
import { readStoreInstallationId } from '../runtime/hosts/platform-probe/host-descriptor'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import { settleRevokedLocalProjectReplies } from './project-client-mail-relay'
import { pendingProjectClientMailAcknowledgments } from './project-client-mail-receipts'
import { ProjectClientPublisherCatalog } from './project-client-publisher-catalog'
import {
  resetPublisherForPairing,
  runConnectedProjectSessionSync,
  type ProjectSessionPublisherState
} from './project-client-publish-snapshot'
import {
  flushReadyProjectClientReplies,
  ProjectClientReplyFlushQueue,
  resolveProjectClientSessionContext
} from './project-client-reply-flush'

const REFRESH_MS = PROJECT_SESSION_LEASE_MS / 3

type Publisher = ProjectSessionPublisherState & {
  running?: AbortController
  refresh?: ReturnType<typeof setTimeout>
  replyQueue: ProjectClientReplyFlushQueue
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

export function wakeProjectClientSessionReplyFlush(
  runtime: OrcaRuntimeService,
  environmentId: string
) {
  relays.get(runtime)?.flushReplies(environmentId)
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
      snapshotSeq: 0,
      replyQueue: new ProjectClientReplyFlushQueue()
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
          publisher.replyQueue.dispose()
        }
      })
  }

  flushReplies(id: string): void {
    const publisher = this.publishers.get(id)
    if (!publisher) {
      return
    }
    publisher.replyQueue.schedule(async (signal) => {
      if (this.publishers.get(id) === publisher) {
        await flushReadyProjectClientReplies({
          runtime: this.runtime,
          transport: this.transport,
          environmentId: id,
          publisher,
          signal
        })
      }
    })
  }

  private remove(id: string): void {
    const publisher = this.publishers.get(id)
    this.publishers.delete(id)
    clearTimeout(publisher?.refresh)
    publisher?.running?.abort()
    publisher?.replyQueue.dispose()
  }

  private async publish(id: string, publisher: Publisher, signal: AbortSignal): Promise<boolean> {
    const context = await resolveProjectClientSessionContext(
      this.runtime,
      this.transport,
      id,
      signal
    )
    if (!context) {
      return false
    }
    const { store, profileDirectory, binding, pairing, grants, grant } = context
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
    resetPublisherForPairing(publisher, binding.pairingRevision, profileDirectory)
    const connection = await acquire()
    if (!connection || !('call' in connection) || signal.aborted) {
      return false
    }
    const isCurrent = () =>
      !signal.aborted && (connection.isCurrent?.() ?? true) && this.runtime.requireStore() === store
    try {
      const installationId = await readStoreInstallationId(null, profileDirectory)
      if (!installationId || !isCurrent()) {
        return false
      }
      return await runConnectedProjectSessionSync({
        runtime: this.runtime,
        publisher,
        connection,
        pairing,
        binding,
        grants,
        grant,
        installationId,
        activity: this.activity.signal,
        signal,
        isCurrent,
        serializeReplies: (operation) => publisher.replyQueue.serialize(operation),
        wake: () => this.wake(id)
      })
    } catch {
      return isCurrent()
    }
  }
}
