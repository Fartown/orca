import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { getRuntimeRestartMarkerPath } from '../../shared/remote-runtime/bootstrap/runtime-restart-marker'
import type {
  KnownRuntimeEnvironment,
  PersistedRuntimeEnvironment
} from '../../shared/remote-runtime/host-catalog/runtime-environments'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { RuntimeClient } from '../runtime/client'
import { RuntimeClientError, type RuntimeCallOptions } from '../runtime/connection/types'
import { RuntimeRestartWait } from '../runtime/connection/runtime-restart-wait'
import {
  collectRelevantDisconnectedSshHosts,
  fetchCrossHostProjectSessions,
  type ProjectSessionsRpcClient
} from './project-sessions-fetcher'

function ok<T>(result: T): RuntimeRpcSuccess<T> {
  return { id: '1', ok: true, result, _meta: { runtimeId: 'rt-1' } }
}

function makeEnv(id: string, name: string): PersistedRuntimeEnvironment {
  return {
    id,
    name,
    createdAt: 1000,
    updatedAt: 1000,
    lastUsedAt: null,
    runtimeId: null,
    endpoints: [
      {
        id: 'ep-1',
        kind: 'websocket',
        label: 'Primary',
        endpoint: 'ws://127.0.0.1:9999',
        publicKeyB64: Buffer.alloc(32, 1).toString('base64'),
        deviceToken: 'tok-1'
      }
    ],
    preferredEndpointId: 'ep-1'
  }
}

type RpcStub = (
  ...args: Parameters<ProjectSessionsRpcClient['call']>
) => ReturnType<ProjectSessionsRpcClient['call']>

function makeClient({
  call = async () => ok({ repos: [], worktrees: [], targets: [] }),
  ...overrides
}: Omit<Partial<ProjectSessionsRpcClient>, 'call'> & {
  call?: RpcStub
} = {}): ProjectSessionsRpcClient {
  const userDataPath = overrides.userDataPath ?? '/isolated-profile'
  const client = new RuntimeClient(userDataPath, undefined, null, null)
  vi.spyOn(client, 'call').mockImplementation(call)
  return {
    userDataPath,
    isRemote: false,
    environmentSelector: null,
    call: client.call.bind(client),
    ...overrides
  }
}

describe('fetchCrossHostProjectSessions', () => {
  it('enforces concurrency cap, records budget_exhausted separately from offline, and passes skipUsageRecord', async () => {
    const activeHosts = new Map<string, number>()
    let maxObservedConcurrentHosts = 0
    let fakeNow = 1_000
    const receivedOptions: RuntimeCallOptions[] = []
    const firstCatalogStarted = Promise.withResolvers<void>()
    const secondHostMethods: string[] = []

    const envs = [
      makeEnv('env-1', 'Dbox-1'),
      makeEnv('env-2', 'Dbox-2'),
      makeEnv('env-3', 'Dbox-3'),
      makeEnv('env-4', 'Dbox-4')
    ]

    const primaryClient = makeClient({
      userDataPath: '/tmp/isolated-profile',
      isRemote: false,
      environmentSelector: null,
      call: async (method, _params, options) => {
        if (options) {
          receivedOptions.push(options)
        }
        if (method === 'repo.list') {
          return ok({
            repos: [
              { id: 'r1', path: '/local/orca', displayName: 'orca', badgeColor: '#000', addedAt: 1 }
            ]
          })
        }
        if (method === 'worktree.ps') {
          return ok({ worktrees: [], truncated: false })
        }
        if (method === 'status.get') {
          return ok({ machineName: 'Mini-Host' })
        }
        if (method === 'ssh.listTargetSummaries') {
          return ok({ targets: [] })
        }
        throw new RuntimeClientError('method_not_found', 'not found')
      }
    })

    const result = await fetchCrossHostProjectSessions({
      client: primaryClient,
      limit: 2000,
      fresh: false,
      concurrency: 2,
      pairedTotalBudgetMs: 500,
      perHostTimeoutMs: 400,
      now: () => fakeNow,
      listSavedEnvironments: async (userDataPath) => {
        expect(userDataPath).toBe('/tmp/isolated-profile')
        return envs
      },
      createPairedClient: (_userDataPath, _timeout, envId) =>
        makeClient({
          userDataPath: '/tmp/isolated-profile',
          isRemote: true,
          environmentSelector: envId,
          call: async (method, _params, options) => {
            if (options) {
              receivedOptions.push(options)
            }
            activeHosts.set(envId, (activeHosts.get(envId) ?? 0) + 1)
            maxObservedConcurrentHosts = Math.max(maxObservedConcurrentHosts, activeHosts.size)
            try {
              if (envId === 'env-1') {
                await Promise.resolve()
                if (method === 'status.get') {
                  return ok({ machineName: 'Dbox-1' })
                }
                if (method === 'repo.list') {
                  return ok({
                    repos: [
                      {
                        id: 'r-d1',
                        path: '/srv/orca',
                        displayName: 'orca',
                        badgeColor: '#000',
                        addedAt: 1
                      }
                    ]
                  })
                }
                if (method === 'worktree.ps') {
                  firstCatalogStarted.resolve()
                  return ok({ worktrees: [] }) // omitted truncated defaults to false
                }
                throw new RuntimeClientError('method_not_found', 'legacy server')
              }
              if (envId === 'env-2') {
                secondHostMethods.push(method)
                await firstCatalogStarted.promise
                // Advance clock past total paired budget while env-2 fails offline!
                fakeNow = 1_600
                throw new RuntimeClientError('runtime_unavailable', 'ECONNREFUSED')
              }
              return ok({ repos: [], worktrees: [] })
            } finally {
              const next = (activeHosts.get(envId) ?? 1) - 1
              if (next <= 0) {
                activeHosts.delete(envId)
              } else {
                activeHosts.set(envId, next)
              }
            }
          }
        })
    })

    // Primary + env-1 succeeded; env-2 offline; env-3 & env-4 skipped as budget_exhausted (NOT offline).
    expect(result.snapshots.map((s) => s.endpointHostId)).toEqual(['local', 'runtime:env-1'])
    expect(result.snapshots[0]?.hostLabel).toBe('Mini-Host')
    expect(result.snapshots[1]?.truncated).toBe(false)
    expect(maxObservedConcurrentHosts).toBeLessThanOrEqual(2)
    expect(secondHostMethods).toEqual(['status.get'])

    const reasonByEnv = new Map(result.unreachableHosts.map((u) => [u.environmentId, u.reason]))
    expect(reasonByEnv.get('env-2')).toBe('offline')
    expect(reasonByEnv.get('env-3')).toBe('budget_exhausted')
    expect(reasonByEnv.get('env-4')).toBe('budget_exhausted')
    expect(receivedOptions.every((o) => o.skipUsageRecord === true)).toBe(true)
  })

  it('does not fan out local paired servers when client.isRemote is true and uses decoded host key fingerprint for --pairing-code', async () => {
    const createPairedSpy = vi.fn()
    const pubKey = Buffer.alloc(32, 9).toString('base64')
    const remoteClient = makeClient({
      userDataPath: '/tmp/profile-remote',
      isRemote: true,
      environmentSelector: null, // --pairing-code with no saved environment
      getResolvedRemotePublicKeyB64: async () => pubKey,
      call: async (method) => {
        if (method === 'repo.list') {
          return ok({ repos: [] })
        }
        if (method === 'worktree.ps') {
          return ok({ worktrees: [], truncated: true })
        }
        if (method === 'status.get') {
          return ok({ machineName: 'Dbox-Unsaved' })
        }
        throw new RuntimeClientError('method_not_found', 'legacy')
      }
    })

    const result = await fetchCrossHostProjectSessions({
      client: remoteClient,
      limit: 2000,
      fresh: false,
      listSavedEnvironments: async () => [makeEnv('env-local', 'ShouldNotDial')],
      createPairedClient: createPairedSpy
    })

    expect(createPairedSpy).not.toHaveBeenCalled()
    expect(result.snapshots).toHaveLength(1)
    expect(result.snapshots[0]?.endpointHostId).toMatch(/^remote:key:[0-9a-f]{16}$/)
    expect(result.snapshots[0]?.hostLabel).toBe('Dbox-Unsaved')
    expect(result.snapshots[0]?.unsavedRemote).toBe(true)
    expect(result.snapshots[0]?.truncated).toBe(true)
  })

  it('keeps saved host order when paired responses arrive out of order', async () => {
    const secondReplied = Promise.withResolvers<void>()
    const result = await fetchCrossHostProjectSessions({
      client: makeClient(),
      limit: 2000,
      fresh: false,
      listSavedEnvironments: async () => [makeEnv('first', 'First'), makeEnv('second', 'Second')],
      createPairedClient: (_path, _timeout, id) =>
        makeClient({
          call: async (method) => {
            if (id === 'first' && method === 'repo.list') {
              await secondReplied.promise
              await new Promise<void>((resolve) => setImmediate(resolve))
            }
            if (id === 'second' && method === 'worktree.ps') {
              secondReplied.resolve()
            }
            return ok({ repos: [], worktrees: [] })
          }
        })
    })

    expect(result.snapshots.map(({ endpointHostId }) => endpointHostId)).toEqual([
      'local',
      'runtime:first',
      'runtime:second'
    ])
  })

  it.each([
    { state: { status: 'disconnected' }, summaryConnected: true, reason: 'ssh_disconnected' },
    { state: null, summaryConnected: undefined, reason: 'ssh_catalog_unavailable' }
  ])(
    'probes independent peers while a managed SSH route reports $reason',
    async ({ state, summaryConnected, reason }) => {
      const sshObservation =
        Promise.withResolvers<RuntimeRpcSuccess<{ state: { status: string } | null }>>()
      const ordinaryStarted = Promise.withResolvers<void>()
      const probed: string[] = []
      const sshMethods: string[] = []
      const managed: KnownRuntimeEnvironment = {
        ...makeEnv('managed', 'Desktop SSH'),
        connectionDependency: 'ssh-tunnel',
        orcadDeployment: {
          kind: 'ssh',
          sshTargetId: 'desktop-target',
          sshTargetGeneration: 1,
          localPort: 9999,
          remotePort: 9999
        }
      }
      const pending = fetchCrossHostProjectSessions({
        client: makeClient({
          call: async (method) => {
            if (method === 'ssh.listTargetSummaries') {
              sshMethods.push(method)
              return ok({
                targets: [
                  { id: 'desktop-target', label: 'Desktop SSH', connected: summaryConnected }
                ]
              })
            }
            if (method === 'ssh.getState') {
              sshMethods.push(method)
              return sshObservation.promise
            }
            return ok({ repos: [], worktrees: [] })
          }
        }),
        limit: 2000,
        fresh: false,
        concurrency: 1,
        listSavedEnvironments: async () => [managed, makeEnv('independent', 'Independent server')],
        createPairedClient: (_path, _timeout, id) => {
          probed.push(id)
          if (id === 'independent') {
            ordinaryStarted.resolve()
          }
          return makeClient()
        }
      })

      await ordinaryStarted.promise
      const probedBeforeSshObservation = [...probed]
      sshObservation.resolve(ok({ state }))
      const result = await pending
      expect(probedBeforeSshObservation).toEqual(['independent'])
      expect(probed).toEqual(['independent'])
      expect(sshMethods).toEqual(['ssh.listTargetSummaries', 'ssh.getState'])
      expect(result.snapshots.map(({ endpointHostId }) => endpointHostId)).toEqual([
        'local',
        'runtime:independent'
      ])
      const disconnected = collectRelevantDisconnectedSshHosts({
        sshTargets: result.sshTargets,
        primaryRepos: [],
        matchedHostIds: new Set(['ssh:desktop-target']),
        foldedToHostId: new Map(),
        reachableHostIds: new Set(result.snapshots.map(({ endpointHostId }) => endpointHostId))
      })
      expect(
        [...result.unreachableHosts, ...disconnected].map(({ hostId, reason }) => [hostId, reason])
      ).toEqual([['ssh:desktop-target', reason]])
    }
  )

  it('aborts in-flight paired reads and does not claim another host after a required primary RPC fails', async () => {
    const pairedStarted = Promise.withResolvers<AbortSignal>()
    const optionalPrimaryResponse = Promise.withResolvers<never>()
    const createPairedClient = vi.fn(() =>
      makeClient({
        call: async (_method, _params, options) => {
          const signal = options!.signal!
          pairedStarted.resolve(signal)
          return await new Promise<never>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true })
          })
        }
      })
    )
    const primary = makeClient({
      call: async (method) => {
        if (method === 'repo.list') {
          await pairedStarted.promise
          throw new Error('primary repository read failed')
        }
        if (method === 'status.get') {
          return optionalPrimaryResponse.promise
        }
        return ok({ worktrees: [], targets: [] })
      }
    })

    await expect(
      fetchCrossHostProjectSessions({
        client: primary,
        limit: 2000,
        fresh: false,
        concurrency: 1,
        listSavedEnvironments: async () => [makeEnv('first', 'First'), makeEnv('second', 'Second')],
        createPairedClient
      })
    ).rejects.toThrow('primary repository read failed')
    expect((await pairedStarted.promise).aborted).toBe(true)
    expect(createPairedClient).toHaveBeenCalledTimes(1)
  })

  it('preserves the primary snapshot when either topology catalog is unreadable', async () => {
    const result = await fetchCrossHostProjectSessions({
      client: makeClient({
        call: async (method) => {
          if (method === 'ssh.listTargetSummaries') {
            throw new Error('SSH catalog failed')
          }
          return ok({ repos: [], worktrees: [] })
        }
      }),
      limit: 2000,
      fresh: false,
      listSavedEnvironments: async () => {
        throw new Error('unparseable credential: test-key')
      }
    })

    expect(result.snapshots.map(({ endpointHostId }) => endpointHostId)).toEqual(['local'])
    expect(result.unreachableHosts.map(({ reason }) => reason)).toEqual([
      'environment_store_unavailable',
      'ssh_catalog_unavailable'
    ])
    expect(JSON.stringify(result)).not.toContain('test-key')
  })

  it('returns primary results at the discovery deadline even if the registry has not replied', async () => {
    vi.useFakeTimers()
    try {
      const registry = Promise.withResolvers<PersistedRuntimeEnvironment[]>()
      const createPairedClient = vi.fn()
      const result = fetchCrossHostProjectSessions({
        client: makeClient(),
        limit: 2000,
        fresh: false,
        primaryTimeoutMs: 100,
        listSavedEnvironments: () => registry.promise,
        createPairedClient
      })
      await vi.advanceTimersByTimeAsync(100)
      const fetched = await result
      expect(fetched.snapshots.map(({ endpointHostId }) => endpointHostId)).toEqual(['local'])
      expect(fetched.unreachableHosts.map(({ reason }) => reason)).toEqual([
        'environment_store_unavailable'
      ])

      registry.resolve([makeEnv('late', 'Late server')])
      await registry.promise
      expect(fetched.pairedEnvironments).toEqual([])
      expect(createPairedClient).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps successful worktree reads but marks real catalog failures on each endpoint', async () => {
    function clientWithFailure(host: string, failedMethod: string): ProjectSessionsRpcClient {
      return makeClient({
        call: async (method) => {
          if (method === failedMethod) {
            throw new RuntimeClientError('runtime_timeout', 'catalog timeout')
          }
          if (method === 'projectHostSetup.list') {
            throw new RuntimeClientError('method_not_found', 'legacy server')
          }
          return ok({
            repos: [{ id: host, path: '/orca', displayName: 'Orca' }],
            worktrees: [{ worktreeId: host }],
            targets: []
          })
        }
      })
    }

    const fetched = await fetchCrossHostProjectSessions({
      client: clientWithFailure('local-worktree', 'project.list'),
      limit: 2000,
      fresh: false,
      listSavedEnvironments: async () => [makeEnv('paired', 'Paired server')],
      createPairedClient: () => clientWithFailure('paired-worktree', 'projectGroup.list')
    })
    expect(fetched.snapshots.map(({ worktrees }) => worktrees[0]?.worktreeId)).toEqual([
      'local-worktree',
      'paired-worktree'
    ])
    expect(
      fetched.unreachableHosts.map(({ hostId, reason, message }) => [hostId, reason, message])
    ).toEqual([
      [
        'local',
        'project_catalog_incomplete',
        'Could not read parts of the project catalog (project.list).'
      ],
      [
        'runtime:paired',
        'project_catalog_incomplete',
        'Could not read parts of the project catalog (projectGroup.list).'
      ]
    ])
  })

  it('uses a unique saved key for pairing-code results and queries only SSH IDs returned by the remote', async () => {
    const key = Buffer.alloc(32, 255)
    const saved: KnownRuntimeEnvironment = {
      ...makeEnv('saved', 'Saved server'),
      orcadDeployment: {
        kind: 'ssh',
        sshTargetId: 'local-ssh',
        sshTargetGeneration: 1,
        localPort: 9999,
        remotePort: 9999
      },
      endpoints: [
        { ...makeEnv('saved', 'Saved server').endpoints[0]!, publicKeyB64: key.toString('base64') }
      ]
    }
    const stateTargets: unknown[] = []
    const client = makeClient({
      isRemote: true,
      getResolvedRemotePublicKeyB64: async () => key.toString('base64url'),
      call: async (method, params) => {
        if (method === 'ssh.listTargetSummaries') {
          throw new RuntimeClientError('method_not_found', 'old server')
        }
        if (method === 'ssh.listTargets') {
          return ok({ targets: [{ id: 'remote-ssh', label: 'Configured name' }] })
        }
        if (method === 'ssh.getState') {
          stateTargets.push(params)
          return ok({ state: { status: 'connected', remotePlatform: 'win32' } })
        }
        return ok({ repos: [], worktrees: [] })
      }
    })
    const request = { client, limit: 2000, fresh: false }
    const result = await fetchCrossHostProjectSessions({
      ...request,
      listSavedEnvironments: async () => [saved]
    })

    expect(result.snapshots[0]).toMatchObject({
      endpointHostId: 'runtime:saved',
      environmentName: 'Saved server',
      unsavedRemote: false
    })
    expect(result.sshTargets[0]).toMatchObject({
      name: 'Configured name',
      remotePlatform: 'win32',
      connected: true
    })
    expect(stateTargets).toEqual([{ targetId: 'remote-ssh' }])
    expect(JSON.stringify(result)).not.toContain(key.toString('base64url'))
    expect(JSON.stringify(result)).not.toContain('tok-1')

    const ambiguous = await fetchCrossHostProjectSessions({
      ...request,
      listSavedEnvironments: async () => [saved, { ...saved, id: 'alias' }]
    })
    expect(ambiguous.snapshots[0]?.endpointHostId).toMatch(/^remote:key:[0-9a-f]{16}$/)
    expect(ambiguous.snapshots[0]?.unsavedRemote).toBe(true)
  })

  it('caps RuntimeRestartWait pause/retry strictly by external deadlineCapMs and AbortSignal', async () => {
    let fakeNow = 10_000
    const sleeps: number[] = []
    const profile = await mkdtemp(join(tmpdir(), 'orca-project-sessions-'))
    try {
      await writeFile(
        getRuntimeRestartMarkerPath(profile),
        JSON.stringify({ reason: 'relaunch', writtenAt: fakeNow, pid: process.pid })
      )
      const wait = new RuntimeRestartWait(profile, {
        now: () => fakeNow,
        sleep: async (ms) => {
          sleeps.push(ms)
          fakeNow += ms
        }
      })
      const constraint = { deadlineCapMs: fakeNow + 250, signal: new AbortController().signal }
      expect(await wait.shouldRetry(constraint)).toBe(true)
      expect(await wait.pause(1_000, constraint)).toBe(false)
      expect(sleeps).toEqual([250])
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('filters disconnected SSH hosts to only those matching the target project or with zero cached repos', () => {
    const disconnected = collectRelevantDisconnectedSshHosts({
      sshTargets: [
        { id: 'ssh-match', name: 'MatchBox', connected: false },
        { id: 'ssh-unrelated', name: 'OtherBox', connected: false },
        { id: 'ssh-empty-cache', name: 'EmptyBox', connected: false },
        { id: 'ssh-folded', name: 'FoldedBox', connected: false }
      ],
      primaryRepos: [
        {
          id: 'r1',
          path: '/a',
          displayName: 'orca',
          badgeColor: '#000',
          addedAt: 1,
          connectionId: 'ssh-match'
        },
        {
          id: 'r2',
          path: '/b',
          displayName: 'other',
          badgeColor: '#000',
          addedAt: 1,
          connectionId: 'ssh-unrelated'
        }
      ],
      matchedHostIds: new Set(['local', 'ssh:ssh-match']),
      foldedToHostId: new Map([['ssh:ssh-folded', 'runtime:env-folded']]),
      reachableHostIds: new Set(['local', 'runtime:env-folded'])
    })

    expect(disconnected.map((h) => h.hostId).sort()).toEqual([
      'ssh:ssh-empty-cache',
      'ssh:ssh-match'
    ])
    expect(disconnected.every((h) => h.reason === 'ssh_disconnected')).toBe(true)
  })
})
