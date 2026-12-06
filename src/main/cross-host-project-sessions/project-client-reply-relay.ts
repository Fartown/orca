import * as z from 'zod'
import type { ProjectGroupingCatalog } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  ProjectMailAcknowledgmentSchema
} from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../shared/orchestration/orchestration-runtime-capabilities'
import { REMOTE_RUNTIME_MAX_INBOUND_REQUEST_JSON_BYTES } from '../../shared/remote-runtime/remote-runtime-memory-limits'
import { RemoteRuntimeClientError } from '../../shared/remote-runtime/remote-runtime-client-error'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { ReadyOrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import type { ProjectClientMailPairing } from './project-client-mail-receipts'
import { projectClientSessionMatches } from './project-client-session-snapshot'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace,
  readProjectMailRecipient
} from './project-mail-current-workspace'
import {
  acknowledgeProjectPeerReply,
  readProjectPeerReplyBatch,
  takeProjectPeerReplyBatch
} from './project-peer-reply-queue'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import { ProjectSessionGrantStore } from './project-session-grant-store'

const ProjectReturnResult = lazyZodSchema(() =>
  z.object({
    projectMailAcknowledgments: z
      .array(ProjectMailAcknowledgmentSchema)
      .max(PROJECT_MAIL_ACK_MAX_ITEMS)
  })
)

export async function relayProjectClientReplies(args: {
  runtime: OrcaRuntimeService
  db: OrchestrationDb
  connection: ReadyOrchestrationEnvironmentTransport
  pairing: ProjectClientMailPairing
  installationId: string
  signal: AbortSignal
  remoteCatalog: ProjectGroupingCatalog
  assertCurrent: () => void
}): Promise<void> {
  const { runtime, db, connection, pairing, installationId, signal, remoteCatalog, assertCurrent } =
    args
  const profileDirectory = runtime.requireStore().getProfileStorageDirectory?.()
  if (!profileDirectory) {
    return
  }
  assertCurrent()
  const grants = new ProjectSessionGrantStore(profileDirectory)
  const local = readOwnProjectSessionCatalogVersion(runtime)
  const matches = projectClientSessionMatches(remoteCatalog, local)
  const sharesProject = (binding: ProjectMailBinding) =>
    matches
      .get(binding.mini.memberRef)
      ?.dboxMatches.some(({ memberRef }) => memberRef === binding.dbox.memberRef) === true
  const candidates = readProjectPeerReplyBatch(db, { pairing, admits: sharesProject })
  const workspaces = new Map<string, Awaited<ReturnType<typeof prepareProjectMailWorkspace>>>()
  for (const sender of new Set(candidates.map(({ thread }) => thread.binding.mini.address))) {
    assertCurrent()
    workspaces.set(
      sender,
      await prepareProjectMailWorkspace(runtime, db, sender).catch(() => undefined)
    )
  }
  const admitted = (binding: ProjectMailBinding) => {
    const prepared = workspaces.get(binding.mini.address)
    if (!prepared || !sharesProject(binding)) {
      return false
    }
    try {
      const sender = readProjectMailRecipient(runtime, db, binding.mini.address)
      return (
        sender.kind === 'recipient' &&
        currentProjectMailMemberRef(runtime, prepared, sender) === binding.mini.memberRef
      )
    } catch {
      return false
    }
  }
  const batch = await grants.withCurrent(pairing, (grant) => {
    assertCurrent()
    return grant.enabled &&
      grant.pendingRevokeRevision === null &&
      readOwnProjectSessionCatalogVersion(runtime).projectSetHash === local.projectSetHash
      ? readProjectPeerReplyBatch(db, {
          pairing,
          admits: (binding) => binding.grantRevision === grant.revision && admitted(binding)
        })
      : []
  })
  if (!batch.length) {
    return
  }
  let selected: typeof batch = []
  const result = await connection.call(
    'orchestration.peerMailReturn',
    undefined,
    undefined,
    { orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION },
    {
      signal,
      prepareRequest: ({ envelope, measure }) => {
        const paramsFor = (count: number) => ({
          items: [],
          projectMail: { installationId, items: batch.slice(0, count).map(({ item }) => item) }
        })
        let low = 1
        let high = batch.length
        let count = 0
        while (low <= high) {
          const middle = Math.floor((low + high) / 2)
          let bytes: number
          try {
            bytes = measure(paramsFor(middle), envelope)
          } catch (error) {
            if (!(error instanceof RemoteRuntimeClientError) || error.code !== 'invalid_argument') {
              throw error
            }
            bytes = Infinity
          }
          if (bytes <= REMOTE_RUNTIME_MAX_INBOUND_REQUEST_JSON_BYTES) {
            count = middle
            low = middle + 1
          } else {
            high = middle - 1
          }
        }
        if (count === 0) {
          throw new OrchestrationError(
            'invalid_argument',
            'The project reply cannot fit the connected server request limit.'
          )
        }
        selected = batch.slice(0, count)
        return { params: paramsFor(count), envelope }
      },
      prepareGuard: async () => {
        const observed = await grants.observe(pairing)
        const grant = observed.grant
        return () => {
          assertCurrent()
          if (!observed.isCurrent()) {
            return false
          }
          if (
            !grant.enabled ||
            grant.pendingRevokeRevision !== null ||
            readOwnProjectSessionCatalogVersion(runtime).projectSetHash !== local.projectSetHash
          ) {
            throw new Error('The project mail scope changed before returning a reply.')
          }
          takeProjectPeerReplyBatch(
            db,
            {
              pairing,
              admits: (binding) => binding.grantRevision === grant.revision && admitted(binding)
            },
            selected
          )
          return true
        }
      }
    }
  )
  if (!result.ok || signal.aborted) {
    return
  }
  assertCurrent()
  const returned = ProjectReturnResult.parse(result.result)
  for (const { thread, item } of selected) {
    const ack = returned.projectMailAcknowledgments.find(
      (candidate) =>
        candidate.conversationId === item.conversationId &&
        candidate.messageId === item.messageId &&
        candidate.sequence === item.sequence
    )
    acknowledgeProjectPeerReply(db, thread, pairing, item, ack, (notice) =>
      runtime.notifyMessageArrived(notice.to_handle, notice.type)
    )
  }
}
