import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeAll, expect, it } from 'vitest'
import { setAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { getPreferredPairedRuntimeConnection } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import {
  addEnvironmentFromPairingCode,
  updateEnvironmentFromPairingCode
} from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { useInlineEnvironmentStoreForCli } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-worker-client'
import { ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY } from '../../../../shared/orchestration/orchestration-runtime-capabilities'
import { OrcaRuntimeService } from '../../../runtime/orca-runtime'
import { RuntimeOrchestrationFederation } from '../../../runtime/orchestration/federation/runtime-orchestration-federation'
import { defineMethod } from '../../../runtime/rpc/core'
import { defineOrchestrationMethod } from '../../../runtime/rpc/methods/orchestration/access/orchestration-method-access'
import { StatusGetParams } from '../../../../shared/rpc-contract/host-management/status-params'
import { OrcaRuntimeRpcServer } from '../../../runtime/rpc/server/runtime-rpc'
import {
  closeRemoteRuntimeRequestConnection,
  closeRemoteRuntimeSharedControlConnection,
  getRemoteRuntimeSharedControlDiagnostics,
  sendRemoteRuntimeConnectionRequest,
  sendRemoteRuntimeSharedControlRequest
} from '../connections/runtime-environment-request-connections'
import { createOrchestrationEnvironmentTransport } from './orchestration-environment-transport'

const cleanups: (() => Promise<void> | void)[] = []
beforeAll(() => useInlineEnvironmentStoreForCli())
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) {
    await cleanup()
  }
})

async function setup() {
  const root = mkdtempSync(join(tmpdir(), 'orca-ready-'))
  const userDataPath = join(root, 'client')
  const peerDataPath = join(root, 'peer')
  mkdirSync(peerDataPath)
  setAppEnvironment({
    getPath: () => userDataPath,
    getAppPath: () => root,
    getVersion: () => '0.0.0',
    isPackaged: () => false,
    onWillQuit: () => {},
    exit: () => {},
    getAppMetrics: () => []
  })
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  const runtime = new OrcaRuntimeService()
  let effects = 0
  let contractSupported = true
  const server = new OrcaRuntimeRpcServer({
    runtime,
    userDataPath: peerDataPath,
    enableWebSocket: true,
    wsPort: 0,
    methods: [
      defineMethod({
        name: 'status.get',
        permission: 'workspace',
        share: 'not-shared',
        callers: { phone: 'execution-host', teammate: { class: 'filtered', hostWindow: 'none' } },
        params: StatusGetParams,
        handler: async () => ({
          runtimeId: runtime.getRuntimeId(),
          capabilities: contractSupported ? [ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY] : []
        })
      }),
      defineOrchestrationMethod({
        name: 'orchestration.federationAck',
        access: { kind: 'localOnly', targets: {} },
        permission: 'workspace',
        share: 'not-shared',
        params: null,
        handler: async () => ++effects
      })
    ]
  })
  cleanups.push(() => server.stop())
  await server.start()
  const pairing = server.createPairingOffer({ address: '127.0.0.1', scope: 'runtime' })
  if (!pairing.available) {
    throw new Error('WebSocket pairing unavailable')
  }
  const environment = await addEnvironmentFromPairingCode(userDataPath, {
    name: 'Ready peer',
    pairingCode: pairing.pairingUrl,
    now: 500
  })
  const paired = getPreferredPairedRuntimeConnection(environment)
  const id = environment.id
  cleanups.push(() => closeRemoteRuntimeRequestConnection(id))
  const federation = new RuntimeOrchestrationFederation(
    runtime,
    createOrchestrationEnvironmentTransport()
  )
  const send = (prepareGuard?: () => Promise<() => void>) =>
    federation.callWorkerServer(id, 'orchestration.federationAck', undefined, 2_000, undefined, {
      sharedReadyOnly: true,
      contractVerified: true,
      prepareGuard
    })
  const connect = async () => {
    expect(
      (await sendRemoteRuntimeSharedControlRequest(id, paired, 'status.get', undefined, 2_000)).ok
    ).toBe(true)
  }
  return {
    id,
    connect,
    send,
    effects: () => effects,
    removeContractSupport: () => {
      contractSupported = false
    },
    connectRequestOnly: () =>
      sendRemoteRuntimeConnectionRequest(id, paired, 'status.get', undefined, 2_000),
    readWithReadyOnly: () =>
      federation.callWorkerServer(id, 'status.get', undefined, 2_000, undefined, {
        readyOnly: true,
        observeOnly: true
      }),
    changePairingRevision: () =>
      updateEnvironmentFromPairingCode(userDataPath, id, {
        pairingCode: pairing.pairingUrl,
        now: 501
      })
  }
}

it('keeps readyOnly compatible with a request socket and verifies sharedReadyOnly on the sending socket', async () => {
  const peer = await setup()
  expect((await peer.connectRequestOnly()).ok).toBe(true)
  await expect(peer.readWithReadyOnly()).resolves.toMatchObject({
    capabilities: [ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY]
  })
  await expect(peer.send()).rejects.toMatchObject({ code: 'runtime_unavailable' })
  expect(getRemoteRuntimeSharedControlDiagnostics(peer.id)).toBeNull()
  expect(peer.effects()).toBe(0)

  await peer.connect()
  await expect(peer.send()).resolves.toBe(1)
  peer.removeContractSupport()
  await expect(peer.send()).rejects.toMatchObject({ code: 'orchestration_migration_required' })
  expect(peer.effects()).toBe(1)
})

it('drops a request when its socket is replaced during authorization', async () => {
  const peer = await setup()
  await peer.connect()
  const prepared = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const call = peer.send(async () => {
    prepared.resolve()
    await release.promise
    return () => {}
  })
  const failed = expect(call).rejects.toMatchObject({ code: 'runtime_unavailable' })
  await prepared.promise
  closeRemoteRuntimeSharedControlConnection(peer.id)
  try {
    await peer.connect()
  } finally {
    release.resolve()
  }
  await failed
  expect(peer.effects()).toBe(0)
  await expect(peer.send()).resolves.toBe(1)
})

it('refuses a new pairing revision even while the previous socket is ready', async () => {
  const peer = await setup()
  await peer.connect()
  await expect(
    peer.send(async () => {
      await peer.changePairingRevision()
      return () => {}
    })
  ).rejects.toMatchObject({ code: 'runtime_environment_changed' })
  expect(peer.effects()).toBe(0)
})
