import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ProjectSessionGrantStore } from './project-session-grant-store'

const pairing = {
  serverFingerprint: 'fixture-server',
  pairingFingerprint: 'fixture-client-credential',
  pairingRevision: 5
}

describe('ProjectSessionGrantStore', () => {
  let profile: string
  let grantFile: string

  beforeEach(async () => {
    profile = await mkdtemp(join(tmpdir(), 'orca-project-session-grants-'))
    grantFile = join(profile, 'cross-host-session-grants.json')
  })

  afterEach(async () => {
    await rm(profile, { recursive: true, force: true })
  })

  it('restores grant and revocation generations after restart and rejects a late receipt', async () => {
    const store = new ProjectSessionGrantStore(profile)
    await expect(store.get(pairing)).resolves.toEqual({
      revision: 0,
      enabled: false,
      pendingRevokeRevision: null
    })
    expect((await store.setEnabled(pairing, false)).revision).toBe(0)
    await expect(stat(grantFile)).rejects.toMatchObject({ code: 'ENOENT' })

    expect((await store.setEnabled(pairing, true)).revision).toBe(1)
    expect((await store.setEnabled(pairing, true)).revision).toBe(1)
    if (process.platform !== 'win32') {
      expect((await stat(grantFile)).mode & 0o777).toBe(0o600)
    }
    await expect(store.setEnabled(pairing, false)).resolves.toEqual({
      revision: 2,
      enabled: false,
      pendingRevokeRevision: 2
    })
    expect((await store.setEnabled(pairing, false)).revision).toBe(2)
    await expect(store.setEnabled(pairing, true)).resolves.toEqual({
      revision: 3,
      enabled: true,
      pendingRevokeRevision: 2
    })
    expect((await store.setEnabled(pairing, false)).revision).toBe(4)

    const reopened = new ProjectSessionGrantStore(profile)
    await expect(reopened.get(pairing)).resolves.toEqual({
      revision: 4,
      enabled: false,
      pendingRevokeRevision: 4
    })
    await expect(reopened.confirmRevocation(pairing, 2)).resolves.toBe(false)
    expect((await reopened.get(pairing)).pendingRevokeRevision).toBe(4)
    await expect(reopened.confirmRevocation(pairing, 4)).resolves.toBe(true)
    await expect(new ProjectSessionGrantStore(profile).get(pairing)).resolves.toEqual({
      revision: 4,
      enabled: false,
      pendingRevokeRevision: null
    })
  })

  it('keeps user choice for the same server and fences both pairing and credential changes', async () => {
    const store = new ProjectSessionGrantStore(profile)
    await store.setEnabled(pairing, true)
    await store.setEnabled(pairing, false)
    await store.setEnabled(pairing, true)

    const replacedTransport = { ...pairing, pairingRevision: 6 }
    expect((await store.get(replacedTransport)).enabled).toBe(false)
    await expect(store.bind(replacedTransport)).resolves.toEqual({
      revision: 4,
      enabled: true,
      pendingRevokeRevision: 2
    })
    await expect(store.confirmRevocation(pairing, 2)).resolves.toBe(false)

    const replacedCredential = {
      ...replacedTransport,
      pairingFingerprint: 'replacement-client-credential',
      pairingRevision: 7
    }
    await expect(store.bind(replacedCredential)).resolves.toEqual({
      revision: 5,
      enabled: true,
      pendingRevokeRevision: null
    })
    expect((await store.get(pairing)).enabled).toBe(false)
    await expect(store.confirmRevocation(replacedTransport, 2)).resolves.toBe(false)
    await expect(store.setEnabled(replacedTransport, false)).rejects.toThrow(
      'server pairing changed'
    )

    const otherServer = { ...replacedCredential, serverFingerprint: 'other-server' }
    await expect(store.bind(otherServer)).resolves.toEqual({
      revision: 0,
      enabled: false,
      pendingRevokeRevision: null
    })
    expect((await store.get(replacedCredential)).revision).toBe(5)
  })

  it('orders concurrent grants, reads, and receipts across instances of one profile', async () => {
    const store = new ProjectSessionGrantStore(profile)
    const otherInstance = new ProjectSessionGrantStore(profile)
    const secondPairing = { ...pairing, serverFingerprint: 'second-server' }

    const results = await Promise.all([
      store.setEnabled(pairing, true),
      otherInstance.setEnabled(secondPairing, true),
      otherInstance.setEnabled(pairing, false),
      store.get(pairing),
      store.confirmRevocation(pairing, 2),
      otherInstance.get(pairing),
      store.get(secondPairing)
    ])
    expect(results).toEqual([
      { revision: 1, enabled: true, pendingRevokeRevision: null },
      { revision: 1, enabled: true, pendingRevokeRevision: null },
      { revision: 2, enabled: false, pendingRevokeRevision: 2 },
      { revision: 2, enabled: false, pendingRevokeRevision: 2 },
      true,
      { revision: 2, enabled: false, pendingRevokeRevision: null },
      { revision: 1, enabled: true, pendingRevokeRevision: null }
    ])
  })

  it('discards a staged change when its caller loses authority before publication', async () => {
    const store = new ProjectSessionGrantStore(profile)
    const controller = new AbortController()
    const change = store.setEnabled(pairing, true, () => {
      controller.signal.throwIfAborted()
      controller.abort(new Error('Profile changed'))
    })
    await expect(change).rejects.toThrow('Profile changed')
    await expect(stat(grantFile)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(store.setEnabled(pairing, true)).resolves.toEqual({
      revision: 1,
      enabled: true,
      pendingRevokeRevision: null
    })
  })

  it('invalidates an observed grant when another store publishes revocation', async () => {
    const store = new ProjectSessionGrantStore(profile)
    const writer = new ProjectSessionGrantStore(profile)
    await store.setEnabled(pairing, true)
    const observation = await store.observe(pairing)
    expect(observation.grant.enabled).toBe(true)
    expect(observation.isCurrent()).toBe(true)
    await writer.setEnabled(pairing, false)
    expect(observation.isCurrent()).toBe(false)
    expect((await store.observe(pairing)).grant).toMatchObject({
      enabled: false,
      pendingRevokeRevision: 2
    })
  })

  it('refuses to load or replace an invalid grant file', async () => {
    const store = new ProjectSessionGrantStore(profile)
    await store.setEnabled(pairing, true)
    const corrupt = '{"version":1,"grants":[{"revision":'
    await writeFile(grantFile, corrupt)
    await expect(store.get(pairing)).rejects.toBeInstanceOf(SyntaxError)
    await expect(store.setEnabled(pairing, true)).rejects.toBeInstanceOf(SyntaxError)
    await expect(readFile(grantFile, 'utf8')).resolves.toBe(corrupt)
  })
})
