import * as z from 'zod'
import type { ProjectGroupingCatalog } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import {
  PROJECT_MAIL_ACK_MAX_ITEMS,
  ProjectMailAcknowledgmentSchema,
  type ProjectMailRejectionReason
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
  deferProjectPeerReplyBatch,
  readProjectPeerReplyBatch,
  settleProjectPeerReplies,
  takeProjectPeerReplyBatch
} from './project-peer-reply-queue'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import { ProjectSessionGrantStore } from './project-session-grant-store'

const ProjectReturnResult = lazyZodSchema(() =>
  z.object({
    projectMailAcknowledgments: z.array(z.unknown()).max(PROJECT_MAIL_ACK_MAX_ITEMS)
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
  const profile = runtime.requireStore()
  const profileDirectory = profile.getProfileStorageDirectory?.()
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
  const senderKey = (binding: ProjectMailBinding) =>
    JSON.stringify([binding.mini.address, binding.mini.orcaSessionId])
  for (const { thread } of candidates) {
    const key = senderKey(thread.binding)
    if (workspaces.has(key)) {
      continue
    }
    assertCurrent()
    workspaces.set(
      key,
      await prepareProjectMailWorkspace(runtime, db, thread.binding.mini.address).catch(
        () => undefined
      )
    )
  }
  const workspaceState = (
    binding: ProjectMailBinding
  ): 'current' | ProjectMailRejectionReason | undefined => {
    const key = senderKey(binding)
    if (!workspaces.has(key)) {
      return undefined
    }
    try {
      const sender = readProjectMailRecipient(
        runtime,
        db,
        binding.mini.address,
        binding.mini.orcaSessionId
      )
      if (sender.kind === 'rejected') {
        return sender.reason
      }
      const member = currentProjectMailMemberRef(runtime, workspaces.get(key), sender)
      return member === binding.mini.memberRef
        ? 'current'
        : member !== undefined
          ? 'project_out_of_scope'
          : undefined
    } catch {
      return undefined
    }
  }
  const admitted = (binding: ProjectMailBinding) =>
    sharesProject(binding) && workspaceState(binding) === 'current'
  const { batch, notices } = await grants.withCurrent(pairing, (grant) => {
    assertCurrent()
    if (readOwnProjectSessionCatalogVersion(runtime).projectSetHash !== local.projectSetHash) {
      return { batch: [], notices: [] }
    }
    const notices = settleProjectPeerReplies(db, pairing, (binding) => {
      if (
        binding.grantRevision < grant.revision ||
        (!grant.enabled && binding.grantRevision === grant.revision)
      ) {
        return 'unauthorized'
      }
      if (!sharesProject(binding)) {
        return 'project_out_of_scope'
      }
      const state = workspaceState(binding)
      return state === 'current' ? undefined : state
    })
    if (!grant.enabled || grant.pendingRevokeRevision !== null) {
      return { batch: [], notices }
    }
    deferProjectPeerReplyBatch(
      db,
      candidates.filter(
        ({ thread }) =>
          thread.binding.grantRevision === grant.revision &&
          workspaceState(thread.binding) === undefined
      )
    )
    return {
      batch: readProjectPeerReplyBatch(db, {
        pairing,
        admits: (binding) => binding.grantRevision === grant.revision && admitted(binding)
      }),
      notices
    }
  })
  for (const notice of notices) {
    runtime.notifyMessageArrived(notice.to_handle, notice.type)
  }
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
  if (!result.ok || runtime.getOrchestrationDb() !== db || runtime.requireStore() !== profile) {
    return
  }
  // The authenticated reply can settle its exact old rows after a grant or connection changes.
  const returned = ProjectReturnResult.parse(result.result).projectMailAcknowledgments.flatMap(
    (candidate) => {
      const ack = ProjectMailAcknowledgmentSchema.safeParse(candidate).data
      return ack ? [ack] : []
    }
  )
  for (const { thread, item } of selected) {
    const ack = returned.find(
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
