import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { ProjectMailAcknowledgment } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import { PROJECT_CLIENT_REPLY_KIND } from '../../shared/cross-host-project-sessions/project-mail-reply'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { clientEnvironmentId } from '../runtime/orchestration/federation/client-asks/client-ask-environment'
import {
  acknowledgeProjectClientMail,
  settleProjectClientMailBindings,
  settleRemovedProjectClientMail,
  settleRevokedProjectClientMail,
  takeProjectClientMailBatch,
  takeProjectClientMailPage
} from './project-client-mail-queue'
import {
  enqueueProjectClientFirstMail,
  readProjectClientMailItem,
  readProjectClientFirstMail,
  type ProjectClientFirstMail
} from './project-client-mail-store'

const conversationId = 'projectconv_59ccbd45e110'
const pairing = {
  deviceId: 'device-current-pair',
  fingerprint: 'pairing-credential-fingerprint',
  installationId: 'mini-installation'
}
const mail: ProjectClientFirstMail = {
  binding: {
    collabScope: 'project_session',
    grantRevision: 4,
    rootMessageId: 'msg_59ccbd45e110',
    dbox: { memberRef: '["local","dbox-notes"]', address: 'orca_session_id:dbox_native' },
    mini: { memberRef: '["local","mini-notes"]', address: 'orca_session_id:mini_native' }
  },
  senderLabel: 'Orca chat on Dbox',
  sender: { name: 'Orca chat', computer: 'Dbox' },
  subject: 'Notes',
  body: 'Ready for review',
  type: 'status'
}

let directory: string
let path: string
let db: OrchestrationDb

it('settles a proven removed recipient without changing a healthy binding or inventing custody', () => {
  const removed = {
    ...mail.binding,
    mini: { ...mail.binding.mini, address: 'orca_session_id:mini_ended' }
  }
  const healthy = { ...mail.binding, rootMessageId: 'msg_59ccbd45e111' }
  enqueueProjectClientFirstMail(db, { ...mail, binding: removed }, pairing)
  enqueueProjectClientFirstMail(db, { ...mail, binding: healthy }, pairing)
  expect(
    settleProjectClientMailBindings(db, pairing, (binding) =>
      binding.mini.address === removed.mini.address ? 'recipient_gone' : undefined
    ).map(({ reply_to, payload }) => [reply_to, JSON.parse(payload ?? '{}').notice.reasonCode])
  ).toEqual([['msg_59ccbd45e110', 'recipient_gone']])
  expect(
    acknowledgeProjectClientMail(db, pairing, [
      {
        conversationId,
        messageId: 'msg_59ccbd45e110',
        sequence: 1,
        outcome: { kind: 'stored' }
      }
    ]).acknowledgments
  ).toEqual([])
  expect(
    takeProjectClientMailBatch(db, { pairing, admits: () => true, limit: 50 }).map(
      ({ messageId }) => messageId
    )
  ).toEqual(['msg_59ccbd45e111'])
})

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'orca-project-first-mail-'))
  path = join(directory, 'orchestration.sqlite')
  db = new OrchestrationDb(path)
})

afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

it('commits the project root and acceptance together and reuses the durable root after restart', () => {
  expect(() =>
    enqueueProjectClientFirstMail(db, mail, pairing, () => {
      throw new Error('receipt write failed')
    })
  ).toThrow('receipt write failed')
  expect(db.peerMail.getPeerMailConversation(conversationId)).toBeUndefined()
  expect(db.relayAcks.listPendingFederationRelay(conversationId, 'to_worker')).toEqual([])

  enqueueProjectClientFirstMail(db, mail, pairing)
  db.close()
  db = new OrchestrationDb(path)
  expect(enqueueProjectClientFirstMail(db, mail, pairing)).toMatchObject({
    dispatch_id: 'projectconv_59ccbd45e110',
    message_id: 'msg_59ccbd45e110',
    sequence: 1,
    kind: 'project_client_ask'
  })
  expect(db.relayAcks.listPendingFederationRelay(conversationId, 'to_worker')).toHaveLength(1)
  expect(() =>
    enqueueProjectClientFirstMail(db, { ...mail, subject: 'Different' }, pairing)
  ).toThrow('The first message ID is already bound to a different project conversation.')
})

it('keeps the project root out of legacy Bot queues and persists dispatch evidence before returning wire content', () => {
  enqueueProjectClientFirstMail(db, mail, pairing)
  const environmentId = clientEnvironmentId(pairing.deviceId, pairing.installationId)
  const ordinary = db.peerMail.openHomePeerMailConversation({
    environmentId,
    localParty: mail.binding.dbox.address,
    localPaneKey: null,
    peerFingerprint: pairing.fingerprint
  })
  db.relayQueue.enqueueFederationRelay({
    dispatchId: ordinary.conversation_id,
    direction: 'to_worker',
    kind: 'client_ask',
    messageId: 'msg_50ccbd45e115',
    payload: '{}'
  })
  expect(db.peerMail.listHomePeerMailEnvironments()).toEqual([])
  expect(
    db.peerMail.listPeerConversationIdsWithPendingReplies(pairing.fingerprint, environmentId)
  ).toEqual([ordinary.conversation_id])
  db.relayAcks.acknowledgeFederationRelay({
    dispatchId: ordinary.conversation_id,
    direction: 'to_worker',
    throughSequence: 1
  })
  expect(readProjectClientFirstMail(db, conversationId)).toMatchObject({
    row: { acked_at: null },
    root: { mayHaveBeenDispatched: false }
  })

  expect(
    takeProjectClientMailBatch(db, {
      pairing: { ...pairing, fingerprint: 'reattested-different-pair' },
      admits: () => true,
      limit: 50
    })
  ).toEqual([])
  const [wire] = takeProjectClientMailBatch(db, {
    pairing,
    admits: () => true,
    limit: 50
  })
  expect(wire).toMatchObject({
    conversationId: 'projectconv_59ccbd45e110',
    messageId: 'msg_59ccbd45e110',
    sequence: 1,
    kind: 'project_client_ask'
  })
  expect(wire && JSON.parse(wire.payload)).toEqual(mail)
  db.close()
  db = new OrchestrationDb(path)
  expect(readProjectClientFirstMail(db, conversationId)).toMatchObject({
    row: { acked_at: null },
    root: { mayHaveBeenDispatched: true }
  })
})

it('records dispatch only for the bounded wire page and can advance to another page', () => {
  const largeBody = '\u0001'.repeat(10_500)
  const ids = Array.from({ length: 50 }, (_, index) => index.toString(16).padStart(12, '0'))
  for (const id of ids) {
    enqueueProjectClientFirstMail(
      db,
      { ...mail, body: largeBody, binding: { ...mail.binding, rootMessageId: `msg_${id}` } },
      pairing
    )
  }
  const selection = { pairing, admits: () => true, limit: 50 }
  const { items: batch, nextOffset } = takeProjectClientMailPage(db, selection)
  expect(batch.length).toBeGreaterThan(20)
  expect(batch.length).toBeLessThan(50)
  expect(Buffer.byteLength(JSON.stringify(batch))).toBeLessThan(2 * 1024 * 1024)
  const nextId = ids[batch.length]
  expect(readProjectClientFirstMail(db, `projectconv_${nextId}`)?.root.mayHaveBeenDispatched).toBe(
    false
  )
  const nextPage = takeProjectClientMailBatch(db, { ...selection, offset: nextOffset })
  expect(nextPage[0]?.messageId).toBe(`msg_${nextId}`)
  expect(readProjectClientFirstMail(db, `projectconv_${nextId}`)?.root.mayHaveBeenDispatched).toBe(
    true
  )
})

it('settles exact project rows and notices atomically across failed revoke and restart', () => {
  const sequence = 1
  enqueueProjectClientFirstMail(db, mail, pairing)
  const bot = db.relayQueue.enqueueFederationRelay({
    dispatchId: conversationId,
    direction: 'to_worker',
    kind: 'client_reply',
    messageId: 'msg_59ccbd45e112',
    payload: '{}'
  })
  const reply = db.relayQueue.enqueueFederationRelay({
    dispatchId: conversationId,
    direction: 'to_worker',
    kind: PROJECT_CLIENT_REPLY_KIND,
    messageId: 'msg_59ccbd45e113',
    payload: JSON.stringify({
      pairing,
      mayHaveBeenDispatched: false,
      mail: {
        binding: mail.binding,
        replyTo: 'msg_59ccbd45e110',
        subject: 'Unsent continuation',
        body: 'A response',
        sender: mail.sender,
        senderLabel: mail.senderLabel
      }
    })
  })
  const newer = enqueueProjectClientFirstMail(
    db,
    {
      ...mail,
      binding: { ...mail.binding, rootMessageId: 'msg_59ccbd45e114', grantRevision: 6 }
    },
    pairing
  )
  const otherInstallation = enqueueProjectClientFirstMail(
    db,
    { ...mail, binding: { ...mail.binding, rootMessageId: 'msg_59ccbd45e115' } },
    { ...pairing, installationId: 'different-installation' }
  )
  expect(
    takeProjectClientMailBatch(db, {
      pairing,
      admits: (binding) => binding.grantRevision === 4,
      limit: 1
    }).map((wire) => wire.messageId)
  ).toEqual(['msg_59ccbd45e110'])
  const stored: ProjectMailAcknowledgment = {
    conversationId,
    messageId: 'msg_59ccbd45e110',
    sequence,
    outcome: { kind: 'stored' }
  }
  expect(
    acknowledgeProjectClientMail(db, { ...pairing, deviceId: 'another-device' }, [stored])
      .acknowledgments
  ).toEqual([])
  expect(
    acknowledgeProjectClientMail(db, pairing, [
      { ...stored, messageId: 'msg_59ccbd45e112' },
      { ...stored, sequence: bot.sequence },
      { ...stored, messageId: reply.message_id, sequence: reply.sequence }
    ]).acknowledgments
  ).toEqual([])

  db.db.exec(`
    CREATE TRIGGER fail_project_notice BEFORE INSERT ON messages
    WHEN NEW.reply_to = 'msg_59ccbd45e113'
    BEGIN SELECT RAISE(ABORT, 'notice write failed'); END
  `)
  expect(() => settleRevokedProjectClientMail(db, pairing, 5)).toThrow('notice write failed')
  expect(
    db.relayItems.getFederationRelayItem(conversationId, 'to_worker', sequence)?.acked_at
  ).toBeNull()
  expect(db.db.prepare('SELECT id FROM messages').all()).toHaveLength(0)
  db.db.exec('DROP TRIGGER fail_project_notice')
  db.close()
  db = new OrchestrationDb(path)

  const revoked = settleRevokedProjectClientMail(db, pairing, 5)
  expect(revoked.map(({ payload }) => JSON.parse(payload ?? 'null'))).toEqual([
    { notice: { requestId: 'msg_59ccbd45e110', reasonCode: 'delivery_unverified' } },
    { notice: { requestId: 'msg_59ccbd45e113', reasonCode: 'unauthorized' } }
  ])
  expect(settleRevokedProjectClientMail(db, pairing, 5)).toEqual([])
  expect(
    db.relayItems.getFederationRelayItem(conversationId, 'to_worker', bot.sequence)?.acked_at
  ).toBeNull()
  expect(
    db.relayItems.getFederationRelayItem(newer.dispatch_id, 'to_worker', newer.sequence)?.acked_at
  ).toBeNull()
  expect(
    db.relayItems.getFederationRelayItem(
      otherInstallation.dispatch_id,
      'to_worker',
      otherInstallation.sequence
    )?.acked_at
  ).toBeNull()
  expect(
    takeProjectClientMailBatch(db, {
      pairing,
      admits: (binding) => binding.grantRevision === 4,
      limit: 50
    })
  ).toEqual([])

  db.close()
  db = new OrchestrationDb(path)
  expect(acknowledgeProjectClientMail(db, pairing, [stored])).toMatchObject({
    acknowledgments: [stored],
    notices: [{ reply_to: 'msg_59ccbd45e110' }]
  })
  expect(acknowledgeProjectClientMail(db, pairing, [stored])).toEqual({
    acknowledgments: [stored],
    notices: []
  })
  expect(
    acknowledgeProjectClientMail(db, pairing, [
      { ...stored, outcome: { kind: 'rejected', reason: 'recipient_gone' } }
    ]).acknowledgments
  ).toEqual([])
  expect(settleRevokedProjectClientMail(db, pairing, 6)).toMatchObject([
    { reply_to: 'msg_59ccbd45e114' }
  ])
  expect(readProjectClientMailItem(db, conversationId, sequence)?.item.settlement).toEqual({
    kind: 'acknowledged',
    outcome: { kind: 'stored' }
  })
})

it('settles a removed pairing conservatively when older rows lack dispatch evidence', () => {
  enqueueProjectClientFirstMail(db, mail, pairing)
  db.db
    .prepare(
      `UPDATE federation_relay_items SET payload = json_remove(payload, '$.mayHaveBeenDispatched')
       WHERE dispatch_id = ? AND direction = 'to_worker' AND sequence = 1`
    )
    .run(conversationId)
  db.close()
  db = new OrchestrationDb(path)

  expect(settleRemovedProjectClientMail(db, () => false)).toEqual([])
  const notices = settleRemovedProjectClientMail(
    db,
    ({ deviceId }) => deviceId === pairing.deviceId
  )
  expect(notices.map(({ payload }) => JSON.parse(payload ?? 'null'))).toEqual([
    { notice: { requestId: 'msg_59ccbd45e110', reasonCode: 'delivery_unverified' } }
  ])
})
