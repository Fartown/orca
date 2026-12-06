import { expect, it } from 'vitest'
import { z } from 'zod'
import type { Repo } from '../../shared/repository/repo-types'
import { LAZY_FORK_RPC_METHOD_GROUPS } from '../fork-runtime/lazy-fork-rpc-method-groups'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { RpcDispatcher } from '../runtime/rpc/dispatcher'
import type { RpcDispatchStreamingOptions } from '../runtime/rpc/dispatch/dispatcher-stream-options'

it('returns only the owner catalog to a paired runtime and rebinds tokens on reconnect', async () => {
  const local: Repo = {
    id: 'notes',
    path: '/private/dont-export/notes',
    displayName: 'Notes',
    badgeColor: '#6b7280',
    addedAt: 1,
    kind: 'folder'
  }
  const other: Repo = {
    ...local,
    id: 'other',
    path: '/not-owned/project',
    displayName: 'Other host project',
    executionHostId: 'runtime:other'
  }
  const store = { getProfileStorageDirectory: () => '/fixture/profile' }
  const runtimeFixture = {
    requireStore: () => store,
    getRuntimeId: () => 'dbox',
    listVisibleRepos: () => [local, other],
    listProjects: () => [],
    listVisibleProjectHostSetups: () => [],
    listVisibleProjectGroups: () => [{ id: 'unused', name: 'Unused folder group' }],
    listVisibleFolderWorkspaces: () => []
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The dispatcher only uses the runtime ID and the catalog RPC reads these exact directory methods.
  const runtime = runtimeFixture as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({
    runtime,
    methods: [],
    lazyGroups: LAZY_FORK_RPC_METHOD_GROUPS
  })
  const request = {
    id: 'catalog',
    authToken: 'fixture',
    method: 'projectSessions.getProjectCatalog',
    params: { installationId: 'mini', instanceId: 'mini-instance' }
  }
  const paired: RpcDispatchStreamingOptions = {
    clientKind: 'runtime',
    pairedDeviceId: 'mini-in-dbox-registry',
    authenticatedCallerFingerprint: 'mini-pairing-credential',
    connectionId: 'first-connection',
    callerScope: { kind: 'runtime-paired', grants: [] }
  }

  await expect(dispatcher.dispatch(request)).resolves.toMatchObject({
    ok: false,
    error: { code: 'mail_requires_server_pairing' }
  })
  const first = await dispatcher.dispatch(request, paired)
  expect(first.ok).toBe(true)
  if (!first.ok) {
    throw new Error(first.error.message)
  }
  expect(JSON.stringify(first.result)).not.toMatch(
    /dont-export|Other host project|not-owned|Unused folder group/
  )
  expect(first.result).toMatchObject({
    members: [expect.objectContaining({ rawRepoId: 'notes' })],
    folderGroupNames: []
  })
  expect(await dispatcher.dispatch(request, paired)).toEqual(first)

  const next = await dispatcher.dispatch(request, { ...paired, connectionId: 'next-connection' })
  expect(next).toMatchObject({ ok: true })
  if (!next.ok) {
    throw new Error(next.error.message)
  }
  expect(next.result).not.toEqual(first.result)
  const { projectSetHash, listenerToken } = z
    .object({ projectSetHash: z.string(), listenerToken: z.string() })
    .parse(first.result)
  expect(next.result).toMatchObject({ projectSetHash })
  expect(next.result).not.toMatchObject({ listenerToken })

  await dispatcher.dispatch(
    { ...request, params: { ...request.params, instanceId: 'new-instance' } },
    paired
  )
  expect(await dispatcher.dispatch(request, paired)).toMatchObject({ ok: true })
  expect(await dispatcher.dispatch(request, paired)).not.toMatchObject({
    result: { listenerToken }
  })

  local.displayName = 'Renamed notes'
  const changed = await dispatcher.dispatch(request, { ...paired, connectionId: 'next-connection' })
  expect(changed).toMatchObject({ ok: true })
  expect(changed).not.toMatchObject({ result: { projectSetHash } })
})
