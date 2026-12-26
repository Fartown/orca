import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { RpcContext } from '../runtime/rpc/core'
import type { ProjectClientMailPairing } from './project-client-mail-receipts'
import { commitProjectClientMail } from './project-client-mail-inbox-store'
import {
  acknowledgeProjectClientMail,
  takeProjectClientMailBatch
} from './project-client-mail-queue'
import {
  enqueueProjectClientFirstMail,
  type ProjectClientFirstMail,
  type ProjectMailPairing
} from './project-client-mail-store'
import {
  acknowledgeProjectPeerReply,
  settleProjectPeerReplies,
  takeProjectPeerReplyBatch
} from './project-peer-reply-queue'
import { acceptProjectMailReturns } from './project-client-mail-return-rpc'
import {
  projectMailRejectionError,
  withProjectMailRejectionNotice
} from './project-mail-delivery-notice'
import { commitProjectPeerReplyReturn } from './project-peer-reply-return'
import {
  originalProjectMailIdentityMatches,
  readProjectReplyAnchor,
  readProjectReplyThread
} from './project-reply-thread'
import { enqueueProjectReply } from './project-reply-mail-store'

const conversationId = 'projectconv_aabbccddeeff'
const replyId = 'msg_111122223333'
const dboxPairing: ProjectMailPairing = {
  deviceId: 'mini-device',
  fingerprint: 'current-pairing-fingerprint',
  installationId: 'mini-installation'
}
const miniPairing: ProjectClientMailPairing = {
  environmentId: 'dbox-environment',
  serverFingerprint: 'dbox-server-fingerprint',
  pairingFingerprint: dboxPairing.fingerprint,
  pairingRevision: 8
}
const mail: ProjectClientFirstMail = {
  binding: {
    collabScope: 'project_session',
    grantRevision: 5,
    rootMessageId: 'msg_aabbccddeeff',
    dbox: { memberRef: '["local","dbox-notes"]', address: 'orca_session_id:dbox_native' },
    mini: { memberRef: '["local","mini-notes"]', address: 'orca_session_id:mini_native' }
  },
  senderLabel: 'Dbox Agent',
  sender: { name: 'Agent', computer: 'Dbox' },
  subject: 'Review',
  body: 'Review the notes',
  type: 'status'
}

const miniReply = {
  senderLabel: 'Mini Agent',
  sender: { name: 'Agent', computer: 'Mini' },
  subject: 'Re: Review',
  body: 'Reviewed'
}

let directory: string
let dbox: OrchestrationDb
let mini: OrchestrationDb

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'orca-project-reply-'))
  dbox = new OrchestrationDb(join(directory, 'dbox.sqlite'))
  mini = new OrchestrationDb(join(directory, 'mini.sqlite'))
  enqueueProjectClientFirstMail(dbox, mail, dboxPairing)
})

afterEach(() => {
  dbox.close()
  mini.close()
  rmSync(directory, { recursive: true, force: true })
})

function deliverRootAndQueueMiniReply() {
  const [first] = takeProjectClientMailBatch(dbox, {
    pairing: dboxPairing,
    admits: () => true,
    limit: 1
  })
  assert(first)
  const inbox = commitProjectClientMail(mini, first, miniPairing, () => ({
    kind: 'store',
    to: mail.binding.mini.address,
    runId: undefined
  }))
  const thread = readProjectReplyThread(mini, conversationId)
  const original = inbox.storedMessage
  assert(original && thread?.side === 'mini')

  expect(() =>
    enqueueProjectReply(mini, thread, original, replyId, miniReply, () => {
      throw new Error('receipt unavailable')
    })
  ).toThrow('receipt unavailable')
  expect(mini.relayAcks.listPendingFederationRelay(conversationId, 'to_home')).toHaveLength(0)
  expect(mini.inbox.getMessageById(mail.binding.rootMessageId)?.read).toBe(0)

  enqueueProjectReply(mini, thread, original, replyId, miniReply)
  enqueueProjectReply(mini, thread, original, replyId, miniReply)
  expect(mini.inbox.getMessageById(mail.binding.rootMessageId)?.read).toBe(1)
  expect(takeProjectPeerReplyBatch(mini, { pairing: miniPairing, admits: () => false })).toEqual([])
  expect(
    takeProjectPeerReplyBatch(mini, {
      pairing: { ...miniPairing, pairingRevision: 9 },
      admits: () => true
    })
  ).toEqual([])
  const [outgoing] = takeProjectPeerReplyBatch(mini, { pairing: miniPairing, admits: () => true })
  assert(outgoing)
  return { thread, outgoing: outgoing.item, rootAck: inbox.acknowledgment }
}

it('replays Mini custody once and preserves one root through five bidirectional continuations and restart', () => {
  const { outgoing, thread, rootAck } = deliverRootAndQueueMiniReply()
  const admitted = commitProjectPeerReplyReturn(dbox, outgoing, dboxPairing, () => ({
    kind: 'store',
    to: mail.binding.dbox.address,
    runId: undefined
  }))
  expect(admitted.acknowledgment).toEqual({
    conversationId: 'projectconv_aabbccddeeff',
    messageId: 'msg_111122223333',
    sequence: 1,
    outcome: { kind: 'stored' }
  })
  expect(admitted.storedMessage).toMatchObject({
    id: replyId,
    to_handle: mail.binding.dbox.address,
    thread_id: 'msg_aabbccddeeff',
    reply_to: 'msg_aabbccddeeff',
    body: 'Reviewed'
  })
  expect(
    acknowledgeProjectPeerReply(mini, thread, miniPairing, outgoing, {
      ...admitted.acknowledgment,
      messageId: 'msg_000000000000'
    })
  ).toBe(false)
  expect(mini.relayAcks.listPendingFederationRelay(conversationId, 'to_home')).toHaveLength(1)
  expect(
    acknowledgeProjectPeerReply(mini, thread, miniPairing, outgoing, admitted.acknowledgment)
  ).toBe(true)
  expect(mini.relayAcks.listPendingFederationRelay(conversationId, 'to_home')).toHaveLength(0)
  expect(
    acknowledgeProjectPeerReply(mini, thread, miniPairing, outgoing, {
      ...admitted.acknowledgment,
      outcome: { kind: 'rejected', reason: 'unauthorized' }
    })
  ).toBe(false)
  expect(
    readProjectReplyAnchor(mini, {
      conversationId,
      binding: mail.binding,
      side: 'mini',
      replyTo: replyId
    })
  ).toBe(true)

  dbox.close()
  dbox = new OrchestrationDb(join(directory, 'dbox.sqlite'))
  expect(
    commitProjectPeerReplyReturn(dbox, outgoing, dboxPairing, () => {
      throw new Error('a replay cannot authorize new mail')
    })
  ).toEqual({ acknowledgment: admitted.acknowledgment })

  expect(acknowledgeProjectClientMail(dbox, dboxPairing, [rootAck]).acknowledgments).toEqual([
    rootAck
  ])
  mini.close()
  mini = new OrchestrationDb(join(directory, 'mini.sqlite'))
  let previousReplyId = replyId
  const rounds = [
    ['msg_555566667771', 'msg_777788889991'],
    ['msg_555566667772', 'msg_777788889992'],
    ['msg_555566667773', 'msg_777788889993'],
    ['msg_555566667774', 'msg_777788889994'],
    ['msg_555566667775', 'msg_777788889995']
  ]
  for (const [round, [outboundId, inboundId]] of rounds.entries()) {
    const dboxThread = readProjectReplyThread(dbox, conversationId)
    const returned = dbox.inbox.getMessageById(previousReplyId)
    assert(dboxThread?.side === 'dbox' && returned)
    enqueueProjectReply(dbox, dboxThread, returned, outboundId, {
      ...mail,
      subject: 'Re: Review',
      body: 'Thank you'
    })
    const [continuation] = takeProjectClientMailBatch(dbox, {
      pairing: dboxPairing,
      admits: () => true,
      limit: 1
    })
    expect(continuation).toMatchObject({
      conversationId,
      messageId: outboundId,
      sequence: round + 2,
      kind: 'project_client_reply'
    })

    const miniInbox = commitProjectClientMail(mini, continuation, miniPairing, () => ({
      kind: 'store',
      to: mail.binding.mini.address,
      runId: undefined
    }))
    expect(miniInbox.storedMessage).toMatchObject({
      id: outboundId,
      thread_id: 'msg_aabbccddeeff',
      reply_to: previousReplyId,
      body: 'Thank you'
    })
    acknowledgeProjectClientMail(dbox, dboxPairing, [miniInbox.acknowledgment])
    const miniThread = readProjectReplyThread(mini, conversationId)
    assert(miniThread?.side === 'mini' && miniInbox.storedMessage)

    enqueueProjectReply(mini, miniThread, miniInbox.storedMessage, inboundId, miniReply)
    const [next] = takeProjectPeerReplyBatch(mini, { pairing: miniPairing, admits: () => true })
    assert(next)
    const dboxInbox = commitProjectPeerReplyReturn(dbox, next.item, dboxPairing, () => ({
      kind: 'store',
      to: mail.binding.dbox.address,
      runId: undefined
    }))
    expect(dboxInbox.storedMessage).toMatchObject({
      id: inboundId,
      thread_id: 'msg_aabbccddeeff',
      reply_to: outboundId,
      body: 'Reviewed'
    })
    expect(
      acknowledgeProjectPeerReply(
        mini,
        next.thread,
        miniPairing,
        next.item,
        dboxInbox.acknowledgment
      )
    ).toBe(true)
    previousReplyId = inboundId
  }
})

it('rejects an unproven anchor without storing mail, and cannot reuse custody for a different pairing or payload', () => {
  const unproven = {
    conversationId,
    messageId: replyId,
    sequence: 1,
    kind: 'project_peer_reply',
    payload: JSON.stringify({
      ...miniReply,
      binding: mail.binding,
      replyTo: mail.binding.rootMessageId
    })
  }
  const refused = commitProjectPeerReplyReturn(dbox, unproven, dboxPairing, () => {
    throw new Error('an unproven anchor cannot authorize mail')
  })
  expect(refused.acknowledgment.outcome).toEqual({ kind: 'rejected', reason: 'delivery_failed' })
  expect(dbox.inbox.getMessageById(replyId)).toBeUndefined()
  expect(() =>
    commitProjectPeerReplyReturn(
      dbox,
      unproven,
      {
        ...dboxPairing,
        fingerprint: 'another-current-pair'
      },
      () => ({ kind: 'rejected', reason: 'unauthorized' })
    )
  ).toThrow('for this pairing')
  expect(() =>
    commitProjectPeerReplyReturn(
      dbox,
      {
        ...unproven,
        payload: unproven.payload.replace('Reviewed', 'Replacement')
      },
      dboxPairing,
      () => ({ kind: 'rejected', reason: 'unauthorized' })
    )
  ).toThrow('different reply')
})

it('stores the rejection and one notice in the Mini sender inbox, including after restart', () => {
  const { thread, outgoing } = deliverRootAndQueueMiniReply()
  acknowledgeProjectClientMail(dbox, dboxPairing, [
    {
      conversationId,
      messageId: mail.binding.rootMessageId,
      sequence: 1,
      outcome: { kind: 'stored' }
    }
  ])
  const refusal = commitProjectPeerReplyReturn(dbox, outgoing, dboxPairing, () => ({
    kind: 'rejected',
    reason: 'project_out_of_scope'
  }))
  expect(refusal.storedMessage).toBeUndefined()
  expect(
    acknowledgeProjectPeerReply(mini, thread, miniPairing, outgoing, refusal.acknowledgment)
  ).toBe(true)
  mini.close()
  mini = new OrchestrationDb(join(directory, 'mini.sqlite'))
  expect(
    acknowledgeProjectPeerReply(mini, thread, miniPairing, outgoing, refusal.acknowledgment)
  ).toBe(true)
  expect(
    mini.inbox
      .getAllMessagesForHandle(mail.binding.mini.address)
      .filter((row) => row.reply_to === replyId)
  ).toMatchObject([
    {
      to_handle: mail.binding.mini.address,
      thread_id: mail.binding.rootMessageId,
      body: 'The sessions no longer share a project.'
    }
  ])
  expect(mini.relayAcks.listPendingFederationRelay(conversationId, 'to_home')).toHaveLength(0)
})

it('settles replies after losing the Mini root and only upgrades custody on a late exact ACK', () => {
  const { thread, outgoing } = deliverRootAndQueueMiniReply()
  const original = mini.inbox.getMessageById(mail.binding.rootMessageId)
  assert(original)
  const unsentId = 'msg_111122223334'
  enqueueProjectReply(mini, thread, original, unsentId, miniReply)
  mini.resets.resetMessages()

  expect(
    settleProjectPeerReplies(mini, { ...miniPairing, pairingRevision: 9 }, () => undefined)
  ).toEqual([])
  expect(
    mini.inbox
      .getAllMessagesForHandle(mail.binding.mini.address)
      .map(({ reply_to, payload }) => [reply_to, JSON.parse(payload ?? '{}').notice.reasonCode])
      .sort()
  ).toEqual([
    ['msg_111122223333', 'delivery_unverified'],
    ['msg_111122223334', 'delivery_failed']
  ])

  mini.close()
  mini = new OrchestrationDb(join(directory, 'mini.sqlite'))
  expect(settleProjectPeerReplies(mini, miniPairing, () => 'unauthorized')).toEqual([])
  expect(mini.relayAcks.listPendingFederationRelay(conversationId, 'to_home')).toEqual([])
  const exactAck = {
    conversationId,
    messageId: replyId,
    sequence: 1,
    outcome: { kind: 'stored' }
  }
  expect(
    acknowledgeProjectPeerReply(
      mini,
      thread,
      miniPairing,
      { ...outgoing, payload: outgoing.payload.replace('Reviewed', 'Changed') },
      exactAck
    )
  ).toBe(false)
  expect(
    acknowledgeProjectPeerReply(
      mini,
      thread,
      miniPairing,
      { ...outgoing, messageId: unsentId, sequence: 2 },
      { ...exactAck, messageId: unsentId, sequence: 2 }
    )
  ).toBe(false)
  expect(acknowledgeProjectPeerReply(mini, thread, miniPairing, outgoing, exactAck)).toBe(true)
  expect(acknowledgeProjectPeerReply(mini, thread, miniPairing, outgoing, exactAck)).toBe(true)
  expect(
    mini.inbox
      .getAllMessagesForHandle(mail.binding.mini.address)
      .filter(
        ({ reply_to, body }) =>
          reply_to === replyId && body === 'The receiving Orca has now confirmed delivery.'
      )
  ).toHaveLength(1)
})

it('moves the attempted return page behind an unattempted reply even after restart', () => {
  const [first] = takeProjectClientMailBatch(dbox, {
    pairing: dboxPairing,
    admits: () => true,
    limit: 1
  })
  assert(first)
  const inbox = commitProjectClientMail(mini, first, miniPairing, () => ({
    kind: 'store',
    to: mail.binding.mini.address,
    runId: undefined
  }))
  const thread = readProjectReplyThread(mini, conversationId)
  assert(thread?.side === 'mini' && inbox.storedMessage)
  for (let index = 0; index <= 50; index++) {
    enqueueProjectReply(
      mini,
      thread,
      inbox.storedMessage,
      `msg_${index.toString(16).padStart(12, '0')}`,
      miniReply
    )
  }
  const selection = { pairing: miniPairing, admits: () => true }
  expect(takeProjectPeerReplyBatch(mini, selection).at(-1)?.item.sequence).toBe(50)
  mini.close()
  mini = new OrchestrationDb(join(directory, 'mini.sqlite'))
  expect(takeProjectPeerReplyBatch(mini, selection)[0]?.item).toMatchObject({
    conversationId,
    sequence: 51,
    messageId: 'msg_000000000032'
  })
  expect(mini.relayItems.getFederationRelayItem(conversationId, 'to_home', 51)?.acked_at).toBeNull()
})

it('returns exact outcomes for a reset root and a healthy reply despite other items being temporarily unverified', async () => {
  const { outgoing: lost } = deliverRootAndQueueMiniReply()
  dbox.resets.resetAll()
  const [healthy, unverified] = ['111100000001', '111100000002'].map((id) => {
    const current = {
      ...mail,
      binding: { ...mail.binding, rootMessageId: `msg_${id}` }
    }
    enqueueProjectClientFirstMail(dbox, current, dboxPairing)
    takeProjectClientMailBatch(dbox, {
      pairing: dboxPairing,
      admits: (binding) => binding.rootMessageId === current.binding.rootMessageId,
      limit: 1
    })
    return {
      ...lost,
      conversationId: `projectconv_${id}`,
      messageId: `msg_${id.replace('1111', '2222')}`,
      payload: JSON.stringify({
        ...miniReply,
        binding: current.binding,
        replyTo: current.binding.rootMessageId
      })
    }
  })
  assert(healthy && unverified)
  const stored = commitProjectPeerReplyReturn(dbox, healthy, dboxPairing, () => ({
    kind: 'store',
    to: mail.binding.dbox.address,
    runId: undefined
  }))
  const runtime = new OrcaRuntimeService(null)
  runtime.setOrchestrationDb(dbox)
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockRejectedValue(
    new OrchestrationError('runtime_unavailable', 'Session state temporarily unreadable.')
  )
  const context = {
    runtime,
    clientKind: 'runtime',
    callerScope: { kind: 'runtime-paired', grants: [] },
    connectionId: 'paired-connection',
    pairedDeviceId: dboxPairing.deviceId,
    authenticatedCallerFingerprint: dboxPairing.fingerprint
  } satisfies RpcContext
  const items = [unverified, { kind: 'malformed' }, lost, healthy]
  expect(
    await acceptProjectMailReturns(context, {
      installationId: dboxPairing.installationId,
      items
    })
  ).toEqual([
    {
      conversationId: 'projectconv_aabbccddeeff',
      messageId: 'msg_111122223333',
      sequence: 1,
      outcome: { kind: 'rejected', reason: 'delivery_failed' }
    },
    stored.acknowledgment
  ])
  expect(
    await acceptProjectMailReturns(
      { ...context, authenticatedCallerFingerprint: 'another-fingerprint' },
      { installationId: dboxPairing.installationId, items }
    )
  ).toEqual([])
  expect(
    dbox.relayItems.getFederationRelayItem(lost.conversationId, 'to_home', lost.sequence)
  ).toBeUndefined()
  expect(
    dbox.relayItems.getFederationRelayItem(unverified.conversationId, 'to_home', 1)
  ).toBeUndefined()
  expect(dbox.inbox.getMessageById(healthy.messageId)?.body).toBe('Reviewed')
})

it('preserves the exact Dbox receipt for a stored reply through a full reset without restoring mail', () => {
  const { outgoing } = deliverRootAndQueueMiniReply()
  const stored = commitProjectPeerReplyReturn(dbox, outgoing, dboxPairing, () => ({
    kind: 'store',
    to: mail.binding.dbox.address,
    runId: undefined
  }))
  dbox.db.exec(`
    UPDATE federation_relay_items SET payload = json_remove(payload, '$.pairing')
    WHERE direction = 'to_home' AND kind = 'project_return_receipt'
  `)
  dbox.resets.resetAll()
  dbox.close()
  dbox = new OrchestrationDb(join(directory, 'dbox.sqlite'))
  expect(dbox.inbox.getMessageById(replyId)).toBeUndefined()
  expect(dbox.relayItems.getFederationRelayItem(conversationId, 'to_worker', 1)).toBeUndefined()
  const neverStore = () => {
    throw new Error('A reset erased this project thread.')
  }
  expect(commitProjectPeerReplyReturn(dbox, outgoing, dboxPairing, neverStore)).toEqual({
    acknowledgment: stored.acknowledgment
  })
  expect(() =>
    commitProjectPeerReplyReturn(
      dbox,
      outgoing,
      { ...dboxPairing, installationId: 'other-installation' },
      neverStore
    )
  ).toThrow('different reply')
  expect(() =>
    commitProjectPeerReplyReturn(
      dbox,
      { ...outgoing, payload: outgoing.payload.replace('Reviewed', 'Changed') },
      dboxPairing,
      neverStore
    )
  ).toThrow('different reply')
  expect(dbox.inbox.getMessageById(replyId)).toBeUndefined()
})

it('keeps one deliberate Dbox refusal per request across restart and leaves offline requests untouched', async () => {
  const runtime = { notifyMessageArrived: () => undefined }
  const attempt = (id: string, error: OrchestrationError) =>
    withProjectMailRejectionNotice(
      {
        runtime,
        db: dbox,
        to: mail.binding.dbox.address,
        subject: 'Review',
        messageId: id,
        rootMessageId: mail.binding.rootMessageId,
        assertCurrent: () => undefined
      },
      async () => {
        throw error
      }
    )
  await expect(attempt(replyId, projectMailRejectionError('unauthorized'))).rejects.toMatchObject({
    code: 'project_mail_unauthorized'
  })
  dbox.close()
  dbox = new OrchestrationDb(join(directory, 'dbox.sqlite'))
  await expect(attempt(replyId, projectMailRejectionError('unauthorized'))).rejects.toMatchObject({
    code: 'project_mail_unauthorized'
  })
  await expect(
    attempt(
      'msg_111122223334',
      new OrchestrationError('remote_runtime_unavailable', 'Session offline.')
    )
  ).rejects.toMatchObject({ code: 'remote_runtime_unavailable' })
  expect(
    dbox.inbox
      .getAllMessagesForHandle(mail.binding.dbox.address)
      .map(({ payload, reply_to }) => [reply_to, JSON.parse(payload ?? '{}')])
  ).toEqual([
    [
      'msg_111122223333',
      {
        notice: { requestId: 'msg_111122223333', reasonCode: 'unauthorized' }
      }
    ]
  ])
})

it('routes a returned Mini reply and async rejection notices into active Run coordinator mailboxes', () => {
  const { outgoing } = deliverRootAndQueueMiniReply()
  const dboxRun = dbox.runs.createRun({
    objective: 'Coordinate on Dbox',
    coordinatorHandle: mail.binding.dbox.address,
    coordinatorPaneKey: null
  })
  const returned = commitProjectPeerReplyReturn(dbox, outgoing, dboxPairing, () => ({
    kind: 'store',
    to: mail.binding.dbox.address,
    mailboxTo: `run:${dboxRun.id}`,
    runId: dboxRun.id
  }))
  expect(returned.acknowledgment.outcome).toEqual({ kind: 'stored' })
  expect(returned.storedMessage).toMatchObject({
    id: replyId,
    to_handle: `run:${dboxRun.id}`,
    run_id: dboxRun.id
  })
  const dboxThread = readProjectReplyThread(dbox, conversationId)
  assert(dboxThread?.side === 'dbox' && returned.storedMessage)
  expect(originalProjectMailIdentityMatches(dbox, dboxThread, returned.storedMessage)).toBe(true)

  const dboxAsyncRejection = acknowledgeProjectClientMail(dbox, dboxPairing, [
    {
      conversationId,
      messageId: mail.binding.rootMessageId,
      sequence: 1,
      outcome: { kind: 'rejected', reason: 'recipient_gone' }
    }
  ])
  expect(dboxAsyncRejection.notices).toMatchObject([
    {
      to_handle: `run:${dboxRun.id}`,
      run_id: dboxRun.id,
      reply_to: mail.binding.rootMessageId
    }
  ])

  const miniRun = mini.runs.createRun({
    objective: 'Coordinate on Mini',
    coordinatorHandle: null,
    coordinatorPaneKey: null,
    coordinatorOrcaSessionId: parseOrcaSessionAddress(mail.binding.mini.address) ?? null
  })
  const miniThread = readProjectReplyThread(mini, conversationId)
  assert(miniThread?.side === 'mini')
  const miniNotices: string[] = []
  expect(
    acknowledgeProjectPeerReply(
      mini,
      miniThread,
      miniPairing,
      outgoing,
      {
        conversationId,
        messageId: replyId,
        sequence: 1,
        outcome: { kind: 'rejected', reason: 'project_out_of_scope' }
      },
      (notice) => miniNotices.push(`${notice.to_handle}:${notice.run_id}`)
    )
  ).toBe(true)
  expect(miniNotices).toEqual([`run:${miniRun.id}:${miniRun.id}`])
})
