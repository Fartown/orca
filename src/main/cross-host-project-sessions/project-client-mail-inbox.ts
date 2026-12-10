import type { ProjectGroupingCatalog } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import { environmentStoreWriteCount } from '../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace,
  readProjectMailRecipient
} from './project-mail-current-workspace'
import {
  assertProjectClientMailIdentity,
  commitProjectClientMail,
  parseProjectClientMail,
  type ProjectClientMailDecision
} from './project-client-mail-inbox-store'
import {
  replayProjectClientMail,
  type ProjectClientMailItem,
  type ProjectClientMailPairing
} from './project-client-mail-receipts'
import { projectClientSessionMatches } from './project-client-session-snapshot'
import { readOwnProjectSessionCatalog } from './project-session-catalog'
import { ProjectSessionGrantStore } from './project-session-grant-store'

function unavailable(message: string): OrchestrationError {
  return new OrchestrationError('runtime_unavailable', message, { effectsApplied: false })
}

/** Imports an item received on the authenticated ready lease that supplied the Dbox catalog. */
export async function importProjectClientMail(args: {
  runtime: OrcaRuntimeService
  db: OrchestrationDb
  item: ProjectClientMailItem
  pairing: ProjectClientMailPairing
  remoteCatalog: ProjectGroupingCatalog
  assertCurrent: () => void
}) {
  const { runtime, db, item, pairing } = args
  const profile = runtime.requireStore()
  const profileDirectory = profile.getProfileStorageDirectory?.()
  if (!profileDirectory) {
    throw unavailable('The project recipient profile is unavailable.')
  }
  const environmentWrites = environmentStoreWriteCount()
  const assertCurrent = () => {
    args.assertCurrent()
    if (
      runtime.requireStore() !== profile ||
      runtime.getOrchestrationDb() !== db ||
      environmentStoreWriteCount() !== environmentWrites
    ) {
      throw unavailable('The project recipient profile or saved pairing changed.')
    }
  }
  assertCurrent()
  assertProjectClientMailIdentity(item)
  const replayed = replayProjectClientMail(db, item, pairing)
  if (replayed) {
    return { acknowledgment: replayed }
  }

  const mailedAddress = parseProjectClientMail(item)?.binding.mini.address
  const workspace = mailedAddress
    ? await prepareProjectMailWorkspace(runtime, db, mailedAddress)
    : undefined
  const grantStore = new ProjectSessionGrantStore(profileDirectory)
  const result = await grantStore.withCurrent(pairing, (grant) => {
    assertCurrent()
    return commitProjectClientMail(db, item, pairing, ({ binding }): ProjectClientMailDecision => {
      if (
        !grant.enabled ||
        grant.pendingRevokeRevision !== null ||
        grant.revision !== binding.grantRevision
      ) {
        return { kind: 'rejected', reason: 'unauthorized' }
      }
      const recipient = readProjectMailRecipient(
        runtime,
        db,
        binding.mini.address,
        binding.mini.orcaSessionId
      )
      if (recipient.kind === 'rejected') {
        return recipient
      }
      const memberRef = currentProjectMailMemberRef(runtime, workspace, recipient)
      const matches = projectClientSessionMatches(
        args.remoteCatalog,
        readOwnProjectSessionCatalog(runtime)
      )
      if (
        memberRef !== binding.mini.memberRef ||
        !matches
          .get(memberRef)
          ?.dboxMatches.some(({ memberRef }) => memberRef === binding.dbox.memberRef)
      ) {
        return { kind: 'rejected', reason: 'project_out_of_scope' }
      }
      return {
        kind: 'store',
        to: recipient.to,
        mailboxTo: recipient.mailboxTo,
        runId: recipient.runId
      }
    })
  })
  if (result.storedMessage) {
    runtime.notifyMessageArrived(result.storedMessage.to_handle, result.storedMessage.type)
  }
  return result
}
