import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { agentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import type { ProjectGroupingCatalog } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import type { Repo } from '../../shared/repository/repo-types'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { PtyLivenessVerdict } from '../../shared/terminal/pty/lifecycle/pty-liveness-verdict'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import {
  mintStructuredWorkerHandle,
  mintStructuredWorkerPaneKey,
  structuredWorkerProcessIncarnation
} from '../runtime/orchestration/terminal-authority/structured-sessions/structured-worker-identity'
import { importProjectClientMail } from './project-client-mail-inbox'
import {
  confirmProjectClientMailAcknowledgments,
  pendingProjectClientMailAcknowledgments
} from './project-client-mail-receipts'
import type { ProjectClientFirstMail } from './project-client-mail-store'
import { takeProjectPeerReplyBatch } from './project-peer-reply-queue'
import { enqueueProjectReply } from './project-reply-mail-store'
import { readProjectReplyThread } from './project-reply-thread'
import { ProjectSessionGrantStore } from './project-session-grant-store'

const workspaceId = 'mini-notes::/fixtures/notes'
const sessionId = 'mini_native'
const itemKey = {
  conversationId: 'projectconv_59ccbd45e110',
  messageId: 'msg_59ccbd45e110',
  sequence: 1
}
const pairing = {
  environmentId: 'dbox-environment',
  serverFingerprint: 'dbox-host-key-fingerprint',
  pairingFingerprint: 'mini-pairing-credential-fingerprint',
  pairingRevision: 7
}
const mail: ProjectClientFirstMail = {
  binding: {
    collabScope: 'project_session',
    grantRevision: 1,
    rootMessageId: 'msg_59ccbd45e110',
    dbox: { memberRef: '["local","dbox-notes"]', address: 'orca_session_id:dbox_native' },
    mini: { memberRef: '["local","mini-notes"]', address: 'orca_session_id:mini_native' }
  },
  senderLabel: 'Project on Dbox',
  sender: { name: 'Project', computer: 'Dbox' },
  subject: 'Notes',
  body: 'Ready for review',
  type: 'status'
}
const item = { ...itemKey, kind: 'project_client_ask', payload: JSON.stringify(mail) }
const remoteCatalog: ProjectGroupingCatalog = {
  members: [
    {
      rawHostId: 'local',
      rawRepoId: 'dbox-notes',
      rawProjectId: 'dbox-notes',
      authoritativeProjectId: null,
      inheritanceProjectId: null,
      projectDisplayName: 'Notes',
      repoDisplayName: 'Notes',
      protectedCheckout: false
    }
  ],
  folderGroupNames: []
}

let directory: string
let path: string
let db: OrchestrationDb
let grants: ProjectSessionGrantStore

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'orca-project-first-mail-inbox-'))
  path = join(directory, 'orchestration.sqlite')
  db = new OrchestrationDb(path)
  grants = new ProjectSessionGrantStore(directory)
  await grants.setEnabled(pairing, true)
})

afterEach(() => {
  setStructuredAgentSessionHost(null)
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

const terminalAddress = 'term_mini_agent'
const terminalPane = 'tab_fixture:leaf_fixture'
const terminalIncarnation = 'pty_fixture:process_fixture'
type TerminalFixture = {
  orcaSessionId?: string
  liveness: PtyLivenessVerdict | null
  issued?: boolean
}

function mini(
  beforeWorkspace?: () => Promise<void>,
  assertCurrent: () => void = () => undefined,
  terminal?: TerminalFixture
) {
  const record = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId }))
  const conversation = agentSessionConversationView({
    ...record,
    location: { ...record.location, workspaceId }
  })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: native recipient routing reads only the conversation index and its visible-tab status.
  setStructuredAgentSessionHost({
    deps: {
      store: {
        getConversation: (id: string) => (id === sessionId ? conversation : null),
        listConversations: () => [conversation],
        getVisibleSessionTabIndex: () => ({ present: false, sessionIds: [] })
      }
    }
  } as never)
  const profile = { getProfileStorageDirectory: () => directory }
  const repo: Repo = {
    id: 'mini-notes',
    displayName: 'Notes',
    kind: 'folder',
    path: '/fixtures/notes',
    addedAt: 0,
    badgeColor: '#000000'
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the profile, workspace catalog, native session host and arrival hook participate in the import.
  const runtime = {
    requireStore: () => profile,
    getOrchestrationDb: () => db,
    ensureStructuredAgentSessionHost: async () => undefined,
    getRuntimeId: () => 'runtime_mini',
    getTerminalLivenessVerdict: () => terminal?.liveness ?? null,
    getOrchestrationDispatchAuthority: (handle: string) =>
      terminal?.issued && handle === terminalAddress
        ? {
            terminalHandle: handle,
            ptyId: 'pty_fixture',
            worktreeId: workspaceId,
            paneKey: terminalPane,
            processIncarnation: terminalIncarnation,
            hostScope: { kind: 'local', hostId: 'local' }
          }
        : null,
    getLiveTerminalPaneKey: (handle: string) =>
      terminal?.issued && handle === terminalAddress ? terminalPane : null,
    readAgentStatusOfPanes: () =>
      terminal?.orcaSessionId
        ? [
            {
              terminalHandle: terminalAddress,
              paneKey: terminalPane,
              worktreeId: workspaceId,
              connectionId: null,
              orcaSessionId: terminal.orcaSessionId
            }
          ]
        : [],
    resolveRuntimeFileTarget: async () => {
      await beforeWorkspace?.()
      return {
        worktree: { id: workspaceId, repoId: 'mini-notes', isArchived: false },
        executionHostId: 'local'
      }
    },
    listVisibleRepos: () => [repo],
    listVisibleFolderWorkspaces: () => [],
    listVisibleProjectGroups: () => [],
    listVisibleProjectHostSetups: () => [],
    listProjects: () => [],
    notifyMessageArrived: () => {
      expect(db.db.isTransaction).toBe(false)
    }
  } as unknown as OrcaRuntimeService
  return {
    repo,
    import: (incoming = item, activePairing = pairing) =>
      importProjectClientMail({
        runtime,
        db,
        pairing: activePairing,
        item: incoming,
        remoteCatalog,
        assertCurrent
      })
  }
}

function terminalMail() {
  return {
    ...item,
    payload: JSON.stringify({
      ...mail,
      binding: {
        ...mail.binding,
        dbox: { ...mail.binding.dbox, address: 'term_dbox_agent' },
        mini: {
          ...mail.binding.mini,
          address: terminalAddress,
          orcaSessionId: 'terminal-agent-first'
        }
      }
    })
  }
}

it('stores a live terminal message at its exact mailbox and binds the reply thread', async () => {
  const { import: receive } = mini(undefined, undefined, {
    orcaSessionId: 'terminal-agent-first',
    issued: true,
    liveness: { status: 'live', ptyIds: ['pty_fixture'] }
  })
  const result = await receive(terminalMail())
  expect(result.acknowledgment.outcome).toEqual({ kind: 'stored' })
  expect(db.getMessageById(itemKey.messageId)).toMatchObject({ to_handle: terminalAddress })
  expect(readProjectReplyThread(db, itemKey.conversationId)?.binding).toMatchObject({
    dbox: { address: 'term_dbox_agent' },
    mini: { address: terminalAddress, orcaSessionId: 'terminal-agent-first' }
  })
})

it('makes lost contact retryable and rejects mail for a replaced agent in the same live pane', async () => {
  const terminal: TerminalFixture = {
    orcaSessionId: 'terminal-agent-first',
    issued: true,
    liveness: { status: 'unverifiable', reason: 'owning host out of contact' }
  }
  const { import: receive } = mini(undefined, undefined, terminal)
  await expect(receive(terminalMail())).rejects.toMatchObject({ code: 'runtime_unavailable' })
  expect(db.getMessageById(itemKey.messageId)).toBeUndefined()
  terminal.liveness = null
  terminal.issued = false
  await expect(receive(terminalMail())).rejects.toMatchObject({ code: 'runtime_unavailable' })
  expect(pendingProjectClientMailAcknowledgments(db, pairing)).toEqual([])

  terminal.issued = true
  terminal.liveness = { status: 'live', ptyIds: ['pty_fixture'] }
  terminal.orcaSessionId = 'terminal-agent-replacement'
  const rejected = await receive(terminalMail())
  expect(rejected.acknowledgment.outcome).toEqual({ kind: 'rejected', reason: 'recipient_gone' })
  expect(db.getMessageById(itemKey.messageId)).toBeUndefined()
})

it('commits the message and exact custody proof together, including concurrent replay and restart', async () => {
  const receiver = mini()
  db.db.exec(`
    CREATE TRIGGER receipt_failure BEFORE INSERT ON federation_relay_items
    WHEN NEW.kind = 'project_client_receipt'
    BEGIN SELECT RAISE(ABORT, 'receipt temporarily unavailable'); END;
  `)
  await expect(receiver.import()).rejects.toThrow('receipt temporarily unavailable')
  expect(db.getPeerMailConversation(item.conversationId)).toBeUndefined()
  expect(db.getPeerMailMessage(item.messageId)).toBeUndefined()
  expect(db.getMessageById(item.messageId)).toBeUndefined()
  expect(pendingProjectClientMailAcknowledgments(db, pairing)).toEqual([])
  db.db.exec('DROP TRIGGER receipt_failure')

  const deliveries = await Promise.all([receiver.import(), receiver.import()])
  const expectedAck = { ...itemKey, outcome: { kind: 'stored' } as const }
  expect(deliveries.map(({ acknowledgment }) => acknowledgment)).toEqual([expectedAck, expectedAck])
  expect(deliveries.filter(({ storedMessage }) => storedMessage)).toHaveLength(1)
  expect(db.getMessageById(item.messageId)).toMatchObject({
    to_handle: 'orca_session_id:mini_native',
    payload: JSON.stringify(mail.binding),
    body: 'Ready for review'
  })
  expect(db.getPeerMailMessage(item.messageId)).toMatchObject({
    conversation_id: 'projectconv_59ccbd45e110',
    remote_party: 'orca_session_id:dbox_native'
  })
  expect(db.listHomePeerMailEnvironments()).toEqual([])
  expect(db.listPeerConversationIdsWithPendingReplies(pairing.pairingFingerprint)).toEqual([])

  db.enqueueFederationRelay({
    dispatchId: 'ordinary-task-queue',
    direction: 'to_worker',
    kind: 'project_client_receipt',
    messageId: 'msg_000000000001',
    payload: '{}'
  })
  db.resetTasks()
  expect(db.getFederationRelayItem('ordinary-task-queue', 'to_worker', 1)).toBeUndefined()
  db.close()
  db = new OrchestrationDb(path)
  receiver.repo.displayName = 'Unrelated Project'
  await expect(receiver.import()).resolves.toEqual({ acknowledgment: expectedAck })
  await expect(
    receiver.import({ ...item, payload: JSON.stringify({ ...mail, body: 'Changed body' }) })
  ).rejects.toMatchObject({ code: 'request_mismatch' })
  expect(pendingProjectClientMailAcknowledgments(db, pairing)).toEqual([expectedAck])
  const newPairing = { ...pairing, pairingRevision: 8 }
  expect(pendingProjectClientMailAcknowledgments(db, newPairing)).toEqual([])
  await expect(receiver.import(item, newPairing)).rejects.toMatchObject({
    code: 'request_mismatch'
  })
  confirmProjectClientMailAcknowledgments(db, newPairing, [expectedAck])
  confirmProjectClientMailAcknowledgments(db, pairing, [
    { ...expectedAck, outcome: { kind: 'rejected', reason: 'unauthorized' } },
    { ...expectedAck, sequence: 2 },
    { ...expectedAck, messageId: 'msg_a9ccbd45e110' }
  ])
  expect(pendingProjectClientMailAcknowledgments(db, pairing)).toEqual([expectedAck])
  confirmProjectClientMailAcknowledgments(db, pairing, [expectedAck])
  expect(pendingProjectClientMailAcknowledgments(db, pairing)).toEqual([])
  await expect(receiver.import()).resolves.toEqual({ acknowledgment: expectedAck })
})

it('persists the authorized grant verdict at commit when revocation wins recipient preparation', async () => {
  const waiting = Promise.withResolvers<void>()
  const workspace = Promise.withResolvers<void>()
  const receiver = mini(() => {
    waiting.resolve()
    return workspace.promise
  })
  const arrival = receiver.import()
  await waiting.promise
  await grants.setEnabled(pairing, false)
  workspace.resolve()
  const rejected = { ...itemKey, outcome: { kind: 'rejected', reason: 'unauthorized' } }
  await expect(arrival).resolves.toMatchObject({ acknowledgment: rejected })
  expect(db.getMessageById(item.messageId)).toBeUndefined()
  await grants.setEnabled(pairing, true)
  await expect(grants.confirmRevocation(pairing, 2)).resolves.toBe(true)
  await expect(receiver.import()).resolves.toEqual({ acknowledgment: rejected })
  expect(pendingProjectClientMailAcknowledgments(db, pairing)).toEqual([rejected])
})

it('rechecks the latest project grouping for the actual recipient workspace before durable admission', async () => {
  const waiting = Promise.withResolvers<void>()
  const workspace = Promise.withResolvers<void>()
  const receiver = mini(() => {
    waiting.resolve()
    return workspace.promise
  })
  const arrival = receiver.import()
  await waiting.promise
  receiver.repo.displayName = 'Unrelated Project'
  workspace.resolve()
  await expect(arrival).resolves.toMatchObject({
    acknowledgment: { ...itemKey, outcome: { kind: 'rejected', reason: 'project_out_of_scope' } }
  })
  expect(db.getPeerMailMessage(item.messageId)).toBeUndefined()
})

it('leaves no inbox state or custody proof when the authenticated connection changes during preparation', async () => {
  const waiting = Promise.withResolvers<void>()
  const workspace = Promise.withResolvers<void>()
  const socket = new AbortController()
  const receiver = mini(
    () => {
      waiting.resolve()
      return workspace.promise
    },
    () => {
      socket.signal.throwIfAborted()
    }
  )
  const arrival = receiver.import()
  await waiting.promise
  socket.abort(new Error('Shared socket generation changed'))
  workspace.resolve()
  await expect(arrival).rejects.toThrow('Shared socket generation changed')
  expect(db.getPeerMailConversation(item.conversationId)).toBeUndefined()
  expect(db.getMessageById(item.messageId)).toBeUndefined()
  expect(pendingProjectClientMailAcknowledgments(db, pairing)).toEqual([])
})

it('never falls back to a managed worker mailbox even in the shared project', async () => {
  const receiver = mini()
  const run = db.createRun({
    objective: 'Manage a worker',
    coordinatorHandle: 'term_coord',
    coordinatorPaneKey: null
  })
  const task = db.createTask({ runId: run.id, spec: 'Worker assignment' })
  db.updateTaskStatus(task.id, 'ready')
  db.createDispatchContext({
    taskId: task.id,
    assigneeHandle: mintStructuredWorkerHandle(),
    assigneePaneKey: mintStructuredWorkerPaneKey(sessionId),
    processIncarnation: structuredWorkerProcessIncarnation(sessionId),
    creator: { kind: 'system' },
    maxDepth: 5
  })

  await expect(receiver.import()).resolves.toMatchObject({
    acknowledgment: { ...itemKey, outcome: { kind: 'rejected', reason: 'managed_worker' } }
  })
  expect(db.getMessageById(item.messageId)).toBeUndefined()
})

it('requires Mini to have dispatched the exact reply anchor and keeps the original continuation sequence', async () => {
  const receiver = mini()
  const first = await receiver.import()
  const thread = readProjectReplyThread(db, item.conversationId)
  assert(first.storedMessage && thread?.side === 'mini')
  const replyId = 'msg_000000000002'
  enqueueProjectReply(db, thread, first.storedMessage, replyId, {
    senderLabel: 'Project on Mini',
    sender: { name: 'Project', computer: 'Mini' },
    subject: 'Review',
    body: 'Looks good'
  })

  const continuation = {
    binding: mail.binding,
    replyTo: replyId,
    sender: mail.sender,
    senderLabel: mail.senderLabel,
    subject: 'Follow-up',
    body: 'One more check'
  }
  const early = {
    conversationId: item.conversationId,
    messageId: 'msg_000000000003',
    sequence: 2,
    kind: 'project_client_reply',
    payload: JSON.stringify(continuation)
  }
  const refused = await receiver.import(early)
  expect(refused.acknowledgment.outcome).toEqual({ kind: 'rejected', reason: 'delivery_failed' })
  expect(db.getMessageById(early.messageId)).toBeUndefined()
  takeProjectPeerReplyBatch(db, { pairing, admits: () => true })
  await expect(receiver.import(early)).resolves.toEqual({ acknowledgment: refused.acknowledgment })

  const current = { ...early, messageId: 'msg_000000000004', sequence: 4 }
  const delivered = await receiver.import(current)
  expect(delivered.acknowledgment).toEqual({
    conversationId: 'projectconv_59ccbd45e110',
    messageId: 'msg_000000000004',
    sequence: 4,
    outcome: { kind: 'stored' }
  })
  expect(delivered.storedMessage).toMatchObject({
    to_handle: 'orca_session_id:mini_native',
    thread_id: 'msg_59ccbd45e110',
    reply_to: 'msg_000000000002',
    body: 'One more check'
  })
  expect(db.getFederationRelayItem(item.conversationId, 'to_worker', 3)).toBeUndefined()
  expect(
    pendingProjectClientMailAcknowledgments(db, pairing).map(({ sequence }) => sequence)
  ).toEqual([1, 2, 4])
})
