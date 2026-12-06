import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  DESKTOP_RPC_CALLER,
  LOCAL_CLI_RPC_CALLER
} from '../runtime/rpc/callers/rpc-caller-identity'
import type { RpcDispatchStreamingOptions } from '../runtime/rpc/dispatch/dispatcher-stream-options'
import { RpcDispatcher } from '../runtime/rpc/dispatcher'
import { LAZY_FORK_RPC_METHOD_GROUPS } from '../fork-runtime/lazy-fork-rpc-method-groups'

it('keeps project session sharing writable only by the local desktop', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'orca-project-grant-rpc-'))
  try {
    const profile = { getProfileStorageDirectory: () => directory }
    const runtimeFixture = {
      getRuntimeId: () => 'mini',
      requireStore: () => profile,
      listOrchestrationWorkerServers: async () => [{ environmentId: 'dbox', name: 'Dbox' }],
      resolveOrchestrationWorkerServer: async () => ({
        environmentId: 'dbox',
        name: 'Dbox',
        peerFingerprint: 'dbox-public-key',
        homePeerFingerprint: 'mini-credential',
        pairingRevision: 1
      })
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: These RPCs only read the supplied profile and pairing APIs plus the dispatcher's runtime ID.
    const runtime = runtimeFixture as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: [],
      lazyGroups: LAZY_FORK_RPC_METHOD_GROUPS
    })
    const call = (
      method: string,
      transport: RpcDispatchStreamingOptions,
      expectedPairingRevision = 1
    ) =>
      dispatcher.dispatch(
        {
          id: 'grant',
          authToken: 'fixture',
          method,
          params: { environmentId: 'dbox', expectedPairingRevision }
        },
        transport
      )
    const desktop = { caller: DESKTOP_RPC_CALLER }
    const paired = {
      clientKind: 'runtime',
      pairedDeviceId: 'device-dbox',
      authenticatedCallerFingerprint: 'dbox-credential',
      callerScope: { kind: 'runtime-paired', grants: [] }
    } as const

    await expect(
      call('projectSessions.collabAllow', { caller: LOCAL_CLI_RPC_CALLER })
    ).resolves.toMatchObject({
      ok: false,
      error: { code: 'approval_requires_person' }
    })
    await expect(call('projectSessions.collabAllow', paired)).resolves.toMatchObject({
      ok: false,
      error: { code: 'approval_requires_person' }
    })
    await expect(call('projectSessions.collabStatus', desktop)).resolves.toMatchObject({
      ok: true,
      result: { enabled: false, revision: 0, pairingRevision: 1 }
    })
    await expect(call('projectSessions.collabAllow', desktop, 0)).resolves.toMatchObject({
      ok: false,
      error: { code: 'server_pairing_changed' }
    })
    await expect(call('projectSessions.collabAllow', desktop)).resolves.toMatchObject({
      ok: true,
      result: { enabled: true, revision: 1 }
    })
    await expect(
      call('projectSessions.collabList', { caller: LOCAL_CLI_RPC_CALLER })
    ).resolves.toMatchObject({
      ok: true,
      result: { servers: [{ environmentId: 'dbox', name: 'Dbox', enabled: true, revision: 1 }] }
    })
    const localList = await call('projectSessions.collabList', { caller: LOCAL_CLI_RPC_CALLER })
    expect(JSON.stringify(localList)).not.toContain('mini-credential')
    await expect(call('projectSessions.collabList', paired)).resolves.toMatchObject({ ok: false })
    await expect(call('projectSessions.collabDisallow', paired)).resolves.toMatchObject({
      ok: false
    })
    await expect(call('projectSessions.collabDisallow', desktop)).resolves.toMatchObject({
      ok: true,
      result: { enabled: false, revision: 2, pendingRevokeRevision: 2 }
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
