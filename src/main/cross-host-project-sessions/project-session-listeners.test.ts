import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { performance } from 'node:perf_hooks'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { Repo } from '../../shared/repository/repo-types'
import {
  ProjectCollabSessionSchema,
  type ProjectCollabSession
} from '../../shared/cross-host-project-sessions/project-session-pull'
import { LAZY_FORK_RPC_METHOD_GROUPS } from '../fork-runtime/lazy-fork-rpc-method-groups'
import { publishSystemResume, publishSystemSuspend } from '../power/system-power-lifecycle'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { RpcDispatcher } from '../runtime/rpc/dispatcher'
import type { RpcDispatchStreamingOptions } from '../runtime/rpc/dispatch/dispatcher-stream-options'
import { ORCHESTRATION_PEER_MAIL_METHODS } from '../runtime/rpc/methods/orchestration/federation/peer-mail-methods'
import {
  forgetProjectSessionConnection,
  forgetProjectSessionDevice
} from './project-session-listener-registry'
import { withProjectClientMailTarget } from './project-session-visibility'
import {
  enqueueProjectClientFirstMail,
  readProjectClientFirstMail
} from './project-client-mail-store'
import { projectSessionSnapshotDigest } from './project-session-snapshot-digest'

const paired: RpcDispatchStreamingOptions = {
  clientKind: 'runtime',
  pairedDeviceId: 'paired-mini',
  authenticatedCallerFingerprint: 'mini-fingerprint',
  connectionId: 'shared-socket',
  callerScope: { kind: 'runtime-paired', grants: [] }
}
const client = { installationId: 'mini-installation', instanceId: 'mini-instance' }
const anchor = { repoId: 'notes', executionHostId: 'local' }
const sshAnchor = { repoId: 'notes', executionHostId: 'ssh:edge' }
const notes: ProjectCollabSession = {
  miniMemberRef: '["local","mini-notes"]',
  dboxMatches: [{ memberRef: '["local","notes"]', matchSource: 'sidebar_name_group' }],
  address: 'orca_session_id:canonical_mini_session',
  state: 'working',
  updatedAt: 7,
  conversationName: 'Daily notes'
}

let directory: string
let db: OrchestrationDb
let runtime: OrcaRuntimeService
let dispatcher: RpcDispatcher
let repos: Repo[]

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'orca-project-session-pull-'))
  db = new OrchestrationDb(join(directory, 'dbox.sqlite'))
  const local: Repo = {
    id: 'notes',
    path: '/private/notes',
    displayName: 'Notes',
    badgeColor: '#6b7280',
    addedAt: 1,
    kind: 'folder'
  }
  repos = [
    local,
    { ...local, id: 'unmatched', path: '/private/unmatched', displayName: 'Unmatched' },
    { ...local, executionHostId: 'ssh:edge', connectionId: 'edge', path: '/ssh/notes' }
  ]
  restartDbox()
})

afterEach(async () => {
  vi.restoreAllMocks()
  db.close()
  await rm(directory, { recursive: true, force: true })
})

function restartDbox() {
  runtime = new OrcaRuntimeService(null)
  const profile = { getProfileStorageDirectory: () => directory }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The fixture provides the sole profile field this code reads.
  vi.spyOn(runtime, 'requireStore').mockReturnValue(profile as RuntimeStore)
  vi.spyOn(runtime, 'listVisibleRepos').mockImplementation(() => repos)
  runtime.setOrchestrationDb(db)
  dispatcher = new RpcDispatcher({
    runtime,
    methods: ORCHESTRATION_PEER_MAIL_METHODS,
    lazyGroups: LAZY_FORK_RPC_METHOD_GROUPS
  })
}

let requestCount = 0
function rpc(method: string, params: unknown, transport?: RpcDispatchStreamingOptions) {
  return dispatcher.dispatch(
    { id: `request-${++requestCount}`, authToken: 'fixture', method, params },
    transport
  )
}

async function catalog(transport = paired, identity = client) {
  const response = await rpc('projectSessions.getProjectCatalog', identity, transport)
  if (!response.ok) {
    throw new Error(response.error.message)
  }
  return z.object({ listenerToken: z.string(), projectSetHash: z.string() }).parse(response.result)
}

function pull(
  projectSessions: unknown,
  transport = paired,
  extra: Readonly<Record<string, unknown>> = {}
) {
  return rpc('orchestration.peerMailPull', { waitMs: 0, projectSessions, ...extra }, transport)
}

function query(project = anchor, transport?: RpcDispatchStreamingOptions) {
  return rpc('projectSessions.listClientSessions', project, transport)
}

function snapshot(
  binding: Awaited<ReturnType<typeof catalog>>,
  sessions = [notes],
  grantRevision = 1,
  snapshotSeq = 1
) {
  return {
    ...client,
    ...binding,
    kind: 'snapshot',
    grantRevision,
    snapshotSeq,
    digest: projectSessionSnapshotDigest(sessions, false),
    sessions,
    moreSessions: false
  }
}

const empty = { ok: true, result: { clients: [] } }
const rejected = { ok: true, result: { projectSessions: { kind: 'rejected' } } }

it('binds terminal mail capability and the current agent ID to the authenticated snapshot digest', async () => {
  const binding = await catalog()
  const terminal = ProjectCollabSessionSchema.parse({
    ...notes,
    address: 'term_current',
    orcaSessionId: 'terminal_agent_current'
  })
  const original = snapshot(binding, [terminal])
  await expect(
    pull({ ...original, takesPtyMail: true }, paired, { projectMail: true })
  ).resolves.toMatchObject(rejected)

  const current = {
    ...original,
    takesPtyMail: true as const,
    digest: projectSessionSnapshotDigest([terminal], false, true)
  }
  await expect(pull(current, paired, { projectMail: true })).resolves.toMatchObject({
    ok: true,
    result: { projectSessions: { kind: 'accepted' } }
  })
  const {
    kind: _kind,
    sessions: _sessions,
    moreSessions: _more,
    takesPtyMail: _pty,
    ...version
  } = current
  await expect(
    pull({ ...version, kind: 'unchanged', snapshotSeq: 2 }, paired, { projectMail: true })
  ).resolves.toMatchObject({ ok: true, result: { projectSessions: { kind: 'accepted' } } })
  await expect(
    withProjectClientMailTarget(
      runtime,
      {
        installationId: client.installationId,
        address: terminal.address,
        dboxMemberRef: notes.dboxMatches[0].memberRef
      },
      (target) => target
    )
  ).resolves.toMatchObject({ takesPtyMail: true, orcaSessionId: 'terminal_agent_current' })
})

it('publishes only for a current catalog member and does not extend the lease on a replay', async () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(5_000)
  const binding = await catalog()
  const initial = snapshot(binding)
  await expect(pull(initial)).resolves.toMatchObject({
    ok: true,
    result: {
      items: [],
      projectSessions: {
        kind: 'accepted',
        ...binding,
        grantRevision: 1,
        snapshotSeq: 1,
        digest: initial.digest
      }
    }
  })
  const visible = await query()
  expect(visible).toMatchObject({
    ok: true,
    result: {
      clients: [
        {
          installationId: 'mini-installation',
          moreSessions: false,
          sessions: [
            {
              address: 'orca_session_id:canonical_mini_session',
              conversationName: 'Daily notes',
              state: 'working',
              updatedAt: 7,
              matchSource: 'sidebar_name_group'
            }
          ]
        }
      ]
    }
  })
  await expect(query(sshAnchor)).resolves.toMatchObject(empty)
  await expect(query({ ...anchor, repoId: 'unmatched' })).resolves.toMatchObject(empty)
  await expect(query(anchor, paired)).resolves.toMatchObject({ ok: false })

  const { sessions: _sessions, moreSessions: _moreSessions, ...version } = initial
  const unchanged = { ...version, kind: 'unchanged', snapshotSeq: 2 }
  clock.mockReturnValue(60_000)
  await expect(pull(unchanged)).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted', snapshotSeq: 2 } }
  })
  await expect(pull(initial)).resolves.toMatchObject(rejected)
  const changed = snapshot(binding, [{ ...notes, conversationName: 'Replacement' }], 1, 2)
  await expect(pull(changed)).resolves.toMatchObject(rejected)

  clock.mockReturnValue(115_000)
  await expect(pull(unchanged)).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted', snapshotSeq: 2 } }
  })
  await expect(query()).resolves.toMatchObject({
    result: { clients: [{ sessions: [{ address: notes.address }] }] }
  })
  clock.mockReturnValue(120_000)
  await expect(query()).resolves.toMatchObject({
    result: {
      clients: [
        {
          installationId: 'mini-installation',
          status: 'stale_offline',
          matchSource: 'sidebar_name_group',
          sessions: []
        }
      ]
    }
  })
  await expect(pull({ ...unchanged, snapshotSeq: 3 })).resolves.toMatchObject({
    result: { projectSessions: { kind: 'resync', projectSetHash: binding.projectSetHash } }
  })
})

it('resyncs an in-flight mail pull when the Dbox project directory changes', async () => {
  const binding = await catalog()
  const request = pull(snapshot(binding), paired, { waitMs: 25_000, projectMail: true })
  await expect
    .poll(() => query(), { timeout: 1_500 })
    .toMatchObject({
      result: { clients: [{ takesProjectMail: true }] }
    })
  repos = repos.map((repo) => ({ ...repo, displayName: 'Renamed project' }))
  runtime.notifyReposChangedForRemoteClients()
  expect(await request).toMatchObject({
    ok: true,
    result: { items: [], projectSessions: { kind: 'resync' } }
  })
})

it('settles only the exact queued binding after a paired scope check', async () => {
  const binding = await catalog()
  const initial = snapshot(binding, [])
  const queued = {
    collabScope: 'project_session',
    grantRevision: 1,
    rootMessageId: 'msg_4b99d27ba6cb',
    dbox: { memberRef: '["local","notes"]', address: 'orca_session_id:local_sender' },
    mini: { memberRef: notes.miniMemberRef, address: notes.address }
  } as const
  enqueueProjectClientFirstMail(
    db,
    {
      binding: queued,
      senderLabel: 'Local sender',
      sender: { name: 'Local sender', computer: 'Dbox' },
      subject: 'Queued',
      body: 'Private body',
      type: 'status'
    },
    {
      deviceId: 'paired-mini',
      fingerprint: 'mini-fingerprint',
      installationId: client.installationId
    }
  )
  const check = await pull(initial, paired, { projectMail: true, projectMailScope: [] })
  expect(check).toMatchObject({
    result: { projectMailItems: [], projectMailScopeChecks: [queued] }
  })
  expect(JSON.stringify(check)).not.toContain('Private body')
  await pull(snapshot(binding, [], 1, 2), paired, {
    projectMail: true,
    projectMailScope: [{ binding: { ...queued, grantRevision: 2 }, reason: 'recipient_gone' }]
  })
  expect(
    readProjectClientFirstMail(db, 'projectconv_4b99d27ba6cb')?.root.settlement
  ).toBeUndefined()
  await pull(snapshot(binding, [], 1, 3), paired, {
    projectMail: true,
    projectMailScope: [{ binding: queued, reason: 'recipient_gone' }]
  })
  expect(readProjectClientFirstMail(db, 'projectconv_4b99d27ba6cb')?.root.settlement).toMatchObject(
    {
      kind: 'revoked',
      reasonCode: 'recipient_gone'
    }
  )
})

it('requires a full snapshot on the first publish after a power transition', async () => {
  const binding = await catalog()
  const initial = snapshot(binding)
  await expect(pull(initial)).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted' } }
  })
  try {
    publishSystemSuspend()
    await expect(query()).resolves.toMatchObject({
      result: { clients: [{ status: 'stale_offline', sessions: [] }] }
    })
  } finally {
    publishSystemResume()
  }
  const { sessions: _sessions, moreSessions: _moreSessions, ...version } = initial
  await expect(pull({ ...version, kind: 'unchanged', snapshotSeq: 2 })).resolves.toMatchObject({
    result: { projectSessions: { kind: 'resync' } }
  })
  await expect(pull(snapshot(binding, [notes], 1, 2))).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted' } }
  })
})

it('rejects stale ownership and malformed project packets while retaining Bot processing', async () => {
  const binding = await catalog()
  const initial = snapshot(binding)
  await expect(
    pull(initial, { ...paired, callerScope: { kind: 'runtime-paired', grants: [], browser: true } })
  ).resolves.toMatchObject(rejected)
  await expect(
    pull(initial, { ...paired, connectionId: 'other-connection' })
  ).resolves.toMatchObject({
    result: { projectSessions: { kind: 'resync' } }
  })
  await expect(
    pull(
      snapshot(binding, [
        { ...notes, dboxMatches: [{ memberRef: 'fake', matchSource: 'project_id' }] }
      ])
    )
  ).resolves.toMatchObject(rejected)
  await expect(pull(snapshot(binding, [notes, notes]))).resolves.toMatchObject(rejected)
  const unicode = Array.from({ length: 32 }, (_, index) => ({
    ...notes,
    address: `orca_session_id:session_${index}`,
    conversationName: '会'.repeat(500)
  }))
  await expect(pull(snapshot(binding, unicode))).resolves.toMatchObject(rejected)
  const { sessions: _sessions, moreSessions: _moreSessions, ...version } = initial
  await expect(pull({ ...version, kind: 'unchanged' })).resolves.toMatchObject({
    result: { projectSessions: { kind: 'resync' } }
  })
  await expect(
    pull({ ...initial, sessions: [{ ...notes, body: 'not an allowed summary field' }] }, paired, {
      clientAsks: { name: 'Mini', session: 'bot-listener', installationId: 'mini-installation' }
    })
  ).resolves.toMatchObject({
    ok: true,
    result: {
      items: [],
      clientAsks: { seenAs: 'mini-fingerprint' },
      projectSessions: { kind: 'rejected' }
    }
  })

  await expect(pull(initial)).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted' } }
  })
  repos[0].displayName = 'Renamed Notes'
  const renamed = await catalog()
  expect(renamed.projectSetHash).not.toBe(binding.projectSetHash)
  await expect(query()).resolves.toMatchObject(empty)
  await expect(pull(initial)).resolves.toMatchObject({
    result: { projectSessions: { kind: 'resync', projectSetHash: renamed.projectSetHash } }
  })

  const replacement = { ...paired, connectionId: 'replacement-connection' }
  const next = await catalog(replacement)
  expect(next.listenerToken).not.toBe(renamed.listenerToken)
  await expect(pull(snapshot(renamed, [notes], 1, 2))).resolves.toMatchObject({
    result: { projectSessions: { kind: 'resync' } }
  })
  await expect(pull(snapshot(next), replacement)).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted' } }
  })
  forgetProjectSessionConnection(runtime, 'replacement-connection')
  await expect(query()).resolves.toMatchObject({
    result: { clients: [{ status: 'stale_offline', sessions: [] }] }
  })
  await expect(pull(snapshot(next, [notes], 1, 2), replacement)).resolves.toMatchObject({
    result: { projectSessions: { kind: 'resync' } }
  })
  forgetProjectSessionDevice(runtime, 'paired-mini')
  await expect(query()).resolves.toMatchObject(empty)
})

it('keeps the grant and revocation watermarks across restart and fails closed on unreadable state', async () => {
  const prior = await catalog()
  const revoked = {
    ...client,
    kind: 'revoke',
    listenerToken: prior.listenerToken,
    grantRevision: 2
  }
  await expect(pull(snapshot(prior))).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted' } }
  })
  await expect(pull(revoked)).resolves.toMatchObject({
    result: {
      projectSessions: { kind: 'revoked', listenerToken: prior.listenerToken, grantRevision: 2 }
    }
  })
  await expect(query()).resolves.toMatchObject(empty)
  await expect(pull(snapshot(prior, [notes], 1, 2))).resolves.toMatchObject(rejected)

  restartDbox()
  const current = await catalog()
  expect(current.listenerToken).not.toBe(prior.listenerToken)
  await expect(pull(snapshot(current, [notes], 2))).resolves.toMatchObject(rejected)
  await expect(pull({ ...revoked, listenerToken: current.listenerToken })).resolves.toMatchObject({
    result: {
      projectSessions: { kind: 'revoked', listenerToken: current.listenerToken, grantRevision: 2 }
    }
  })
  await expect(pull(snapshot(current, [notes], 3))).resolves.toMatchObject({
    result: { projectSessions: { kind: 'accepted', grantRevision: 3 } }
  })
  await expect(query()).resolves.not.toMatchObject(empty)
  await expect(pull({ ...revoked, listenerToken: current.listenerToken })).resolves.toMatchObject({
    result: { projectSessions: { kind: 'revoked', grantRevision: 2 } }
  })
  await expect(query()).resolves.not.toMatchObject(empty)

  const revocationFile = join(directory, 'cross-host-session-revocations.json')
  if (process.platform !== 'win32') {
    expect((await stat(revocationFile)).mode & 0o777).toBe(0o600)
  }
  await writeFile(revocationFile, '{}')
  await expect(pull(snapshot(current, [notes], 3, 2))).resolves.toMatchObject(rejected)
  await expect(query()).resolves.toMatchObject({ ok: false })
})
