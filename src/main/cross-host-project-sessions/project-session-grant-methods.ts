import {
  ProjectSessionGrantParams,
  ProjectSessionGrantUpdateParams
} from '../../shared/rpc-contract/project-session-grant-params'
import { environmentStoreWriteCount } from '../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { defineMethod, type RpcContext } from '../runtime/rpc/core'
import { isPersonCaller } from '../runtime/rpc/methods/orchestration/access/worker-approval-access'
import { ProjectSessionGrantStore } from './project-session-grant-store'

async function accessPairedServerGrant(
  ctx: RpcContext,
  environmentId: string,
  update?: { enabled: boolean; expectedPairingRevision: number }
) {
  if (
    ctx.caller?.kind !== 'desktop' ||
    ctx.pairedDeviceId !== undefined ||
    ctx.plugin !== undefined ||
    !isPersonCaller(ctx)
  ) {
    throw new OrchestrationError(
      'approval_requires_person',
      'Only the local Orca desktop can manage project session sharing.',
      { effectsApplied: false }
    )
  }

  const store = ctx.runtime.requireStore()
  const profileDirectory = store.getProfileStorageDirectory?.()
  if (!profileDirectory) {
    throw new OrchestrationError('runtime_unavailable', 'The local Orca profile is unavailable.')
  }

  const pairingChanged = () =>
    new OrchestrationError(
      'server_pairing_changed',
      'The saved server pairing or local profile changed. Refresh the server before trying again.',
      { effectsApplied: false }
    )
  const observedRegistry = environmentStoreWriteCount()
  const assertCurrent = (): void => {
    ctx.signal?.throwIfAborted()
    if (ctx.runtime.requireStore() !== store || environmentStoreWriteCount() !== observedRegistry) {
      throw pairingChanged()
    }
  }
  const server = await ctx.runtime.resolveOrchestrationWorkerServer(environmentId)
  assertCurrent()
  const { peerFingerprint, homePeerFingerprint, pairingRevision } = server
  if (
    server.environmentId !== environmentId ||
    !homePeerFingerprint ||
    pairingRevision === undefined ||
    (update && update.expectedPairingRevision !== pairingRevision)
  ) {
    throw pairingChanged()
  }

  const binding = {
    serverFingerprint: peerFingerprint,
    pairingFingerprint: homePeerFingerprint,
    pairingRevision
  }
  const grants = new ProjectSessionGrantStore(profileDirectory)
  const grant = update
    ? await grants.setEnabled(binding, update.enabled, assertCurrent)
    : await grants.get(binding)
  if (!update) {
    assertCurrent()
  } else {
    const { wakeProjectClientSessionRelay } = await import('./project-client-session-relay')
    wakeProjectClientSessionRelay(ctx.runtime, environmentId)
  }
  return { ...grant, pairingRevision }
}

export const PROJECT_SESSION_GRANT_METHODS = [
  defineMethod({
    name: 'projectSessions.collabStatus',
    permission: 'settings-write',
    share: 'not-shared',
    params: ProjectSessionGrantParams,
    handler: (params, ctx) => accessPairedServerGrant(ctx, params.environmentId)
  }),
  defineMethod({
    name: 'projectSessions.collabAllow',
    permission: 'settings-write',
    share: 'not-shared',
    params: ProjectSessionGrantUpdateParams,
    handler: (params, ctx) =>
      accessPairedServerGrant(ctx, params.environmentId, { ...params, enabled: true })
  }),
  defineMethod({
    name: 'projectSessions.collabDisallow',
    permission: 'settings-write',
    share: 'not-shared',
    params: ProjectSessionGrantUpdateParams,
    handler: (params, ctx) =>
      accessPairedServerGrant(ctx, params.environmentId, { ...params, enabled: false })
  })
]
