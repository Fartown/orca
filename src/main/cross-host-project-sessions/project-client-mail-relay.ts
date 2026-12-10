import * as z from 'zod'
import { PROJECT_MAIL_ACK_MAX_ITEMS } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { PROJECT_CLIENT_FIRST_MAIL_KIND } from '../../shared/cross-host-project-sessions/project-mail-binding'
import { PROJECT_CLIENT_REPLY_KIND } from '../../shared/cross-host-project-sessions/project-mail-reply'
import type { ProjectGroupingCatalog } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import { environmentStoreWriteCount } from '../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import { PeerMailItem } from '../../shared/rpc-contract/orchestration/orchestration-peer-mail-params'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { ReadyOrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { relayProjectClientMailAcknowledgments } from './project-client-mail-ack-relay'
import { importProjectClientMail } from './project-client-mail-inbox'
import { relayProjectClientReplies } from './project-client-reply-relay'
import {
  pendingProjectClientMailAcknowledgments,
  type ProjectClientMailPairing
} from './project-client-mail-receipts'
import { settleProjectPeerReplies } from './project-peer-reply-queue'
import { rememberMiniProjectReplyAuthority } from './project-mini-reply-authority'

const ProjectItems = lazyZodSchema(() => z.array(z.unknown()).max(PROJECT_MAIL_ACK_MAX_ITEMS))
export const PROJECT_MAIL_WAIT_MS = 15_000

export function settleRevokedLocalProjectReplies(
  runtime: OrcaRuntimeService,
  pairing: ProjectClientMailPairing,
  revokedThrough: number
): void {
  const db = runtime.getOrchestrationDb()
  for (const notice of settleProjectPeerReplies(db, pairing, (binding) =>
    binding.grantRevision <= revokedThrough ? 'unauthorized' : undefined
  )) {
    runtime.notifyMessageArrived(notice.to_handle, notice.type)
  }
}

export function createProjectClientConnectionGuard(args: {
  runtime: OrcaRuntimeService
  store: ReturnType<OrcaRuntimeService['requireStore']>
  db: OrchestrationDb
  connection: ReadyOrchestrationEnvironmentTransport
  signal: AbortSignal
}): () => void {
  const { runtime, store, db, connection, signal } = args
  const environmentGeneration = environmentStoreWriteCount()
  return () => {
    signal.throwIfAborted()
    if (
      !connection.isCurrent?.() ||
      environmentStoreWriteCount() !== environmentGeneration ||
      runtime.requireStore() !== store ||
      runtime.getOrchestrationDb() !== db
    ) {
      throw new OrchestrationError('runtime_unavailable', 'The project mail connection changed.')
    }
  }
}

export function createProjectClientMailRelay(args: {
  runtime: OrcaRuntimeService
  connection: ReadyOrchestrationEnvironmentTransport
  pairing: ProjectClientMailPairing
  installationId: string
  signal: AbortSignal
  serializeReplies?: (operation: () => Promise<void>) => Promise<void>
}) {
  const { runtime, connection, pairing, signal } = args
  const db = runtime.getOrchestrationDb()
  const store = runtime.requireStore()
  const assertCurrent = createProjectClientConnectionGuard({
    runtime,
    store,
    db,
    connection,
    signal
  })
  const whileCurrent = async (operation: () => Promise<unknown>) => {
    assertCurrent()
    try {
      await operation()
    } catch {
      assertCurrent()
    }
  }
  const flush = () =>
    whileCurrent(() => relayProjectClientMailAcknowledgments({ ...args, db, assertCurrent }))
  const importItems = async (items: unknown, remoteCatalog: ProjectGroupingCatalog) => {
    const parsed = ProjectItems.safeParse(items)
    if (!parsed.success) {
      return false
    }
    const stalled = new Set<string>()
    let attempted = false
    for (const candidate of parsed.data) {
      const item = PeerMailItem.safeParse(candidate).data
      if (
        !item ||
        stalled.has(item.conversationId) ||
        (item.kind !== PROJECT_CLIENT_FIRST_MAIL_KIND && item.kind !== PROJECT_CLIENT_REPLY_KIND)
      ) {
        continue
      }
      attempted = true
      try {
        await importProjectClientMail({
          runtime,
          db,
          item: { ...item, kind: item.kind },
          pairing,
          remoteCatalog,
          assertCurrent
        })
      } catch {
        assertCurrent()
        stalled.add(item.conversationId)
      }
    }
    return attempted
  }
  return {
    flush,
    async exchange(items: unknown, remoteCatalog: ProjectGroupingCatalog, grantRevision: number) {
      assertCurrent()
      rememberMiniProjectReplyAuthority(runtime, {
        pairing,
        remoteCatalog,
        grantRevision,
        isCurrent: () => connection.isCurrent?.() === true
      })
      if (await importItems(items, remoteCatalog)) {
        await flush()
      }
      const runReplies = () =>
        whileCurrent(() => relayProjectClientReplies({ ...args, db, assertCurrent, remoteCatalog }))
      await (args.serializeReplies ? args.serializeReplies(runReplies) : runReplies())
    },
    owesAcknowledgment: () => pendingProjectClientMailAcknowledgments(db, pairing).length > 0
  }
}
