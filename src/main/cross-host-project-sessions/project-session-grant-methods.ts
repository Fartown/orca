import {
  ProjectSessionGrantParams,
  ProjectSessionGrantUpdateParams,
  type ProjectSessionGrantListRow
} from '../../shared/rpc-contract/project-session-grant-params'
import { environmentStoreWriteCount } from '../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { defineMethod, type RpcContext } from '../runtime/rpc/core'
import { isPersonCaller } from '../runtime/rpc/methods/orchestration/access/worker-approval-access'
import {
  ProjectSessionGrantStore,
  type ProjectSessionGrantBinding
} from './project-session-grant-store'

async function listPairedServerGrants(
  ctx: RpcContext
): Promise<{ servers: ProjectSessionGrantListRow[] }> {
  if (
    (ctx.caller?.kind !== 'local-cli' && ctx.caller?.kind !== 'desktop') ||
    ctx.pairedDeviceId !== undefined ||
    ctx.plugin !== undefined ||
    (ctx.callerScope !== undefined && ctx.callerScope.kind !== 'owner')
  ) {
    throw new OrchestrationError(
      'approval_requires_person',
      'Only the local Orca profile can list project session sharing.',
      { effectsApplied: false }
    )
  }
  const store = ctx.runtime.requireStore()
  const profileDirectory = store.getProfileStorageDirectory?.()
  if (!profileDirectory) {
    throw new OrchestrationError('runtime_unavailable', 'The local Orca profile is unavailable.')
  }
  const registryGeneration = environmentStoreWriteCount()
  const saved = await ctx.runtime.listOrchestrationWorkerServers()
  const rows: { environmentId: string; name: string; binding: ProjectSessionGrantBinding }[] = []
  for (const { environmentId, name } of saved) {
    ctx.signal?.throwIfAborted()
    const server = await ctx.runtime.resolveOrchestrationWorkerServer(environmentId)
    if (
      server.environmentId === environmentId &&
      !server.sharedHost &&
      server.homePeerFingerprint &&
      server.pairingRevision !== undefined
    ) {
      rows.push({
        environmentId,
        name,
        binding: {
          serverFingerprint: server.peerFingerprint,
          pairingFingerprint: server.homePeerFingerprint,
          pairingRevision: server.pairingRevision
        }
      })
    }
  }
  const grants = await new ProjectSessionGrantStore(profileDirectory).getMany(
    rows.map(({ binding }) => binding)
  )
  ctx.signal?.throwIfAborted()
  if (ctx.runtime.requireStore() !== store || environmentStoreWriteCount() !== registryGeneration) {
    throw new OrchestrationError(
      'server_pairing_changed',
      'The local server pairings changed while reading project session sharing.',
      { effectsApplied: false }
    )
  }
  return {
    servers: rows.map(({ environmentId, name }, index) => ({
      environmentId,
      name,
      ...grants[index]!
    }))
  }
}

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
    name: 'projectSessions.collabList',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: null,
    handler: (_params, ctx) => listPairedServerGrants(ctx)
  }),
  defineMethod({
    name: 'projectSessions.collabStatus',
    permission: 'settings-write',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSessionGrantParams,
    handler: (params, ctx) => accessPairedServerGrant(ctx, params.environmentId)
  }),
  defineMethod({
    name: 'projectSessions.collabAllow',
    permission: 'settings-write',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSessionGrantUpdateParams,
    handler: (params, ctx) =>
      accessPairedServerGrant(ctx, params.environmentId, { ...params, enabled: true })
  }),
  defineMethod({
    name: 'projectSessions.collabDisallow',
    permission: 'settings-write',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSessionGrantUpdateParams,
    handler: (params, ctx) =>
      accessPairedServerGrant(ctx, params.environmentId, { ...params, enabled: false })
  })
]
