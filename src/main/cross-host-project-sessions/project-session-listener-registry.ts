import { randomUUID } from 'node:crypto'
import { BoundedMap } from '../../shared/collections/bounded-map'
import type { ProjectCollabSession } from '../../shared/cross-host-project-sessions/project-session-pull'
import { systemPowerGeneration } from '../power/system-power-lifecycle'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import type { RpcContext } from '../runtime/rpc/core'

type ClientIdentity = { installationId: string; instanceId: string }
type Snapshot = {
  grantRevision: number
  projectSetHash: string
  snapshotSeq: number
  digest: string
  sessions: ProjectCollabSession[]
  moreSessions: boolean
  expiresAt: number
  powerGeneration: number
  takesProjectMail: boolean
  takesPtyMail?: true
  receivedAt: number
}

export function projectSessionSnapshotIsCurrent(snapshot: Snapshot, now: number): boolean {
  return snapshot.expiresAt > now && snapshot.powerGeneration === systemPowerGeneration()
}

export type ProjectSessionListener = {
  token: string
  store: ReturnType<OrcaRuntimeService['requireStore']>
  profileDirectory: string
  installationId: string
  instanceId: string
  deviceId: string
  fingerprint: string
  connectionId: string | null
  snapshot?: Snapshot
  previousSnapshot?: Snapshot
}

const listenerRegistries = new WeakMap<
  OrcaRuntimeService,
  BoundedMap<string, ProjectSessionListener>
>()
export function listenersFor(runtime: OrcaRuntimeService) {
  let listeners = listenerRegistries.get(runtime)
  if (!listeners) {
    listeners = new BoundedMap({ maxEntries: 1_024 })
    listenerRegistries.set(runtime, listeners)
  }
  return listeners
}

export function pairingFor(ctx: RpcContext) {
  if (
    ctx.clientKind !== 'runtime' ||
    ctx.callerScope?.kind !== 'runtime-paired' ||
    ctx.callerScope.browser ||
    ctx.pairedDeviceParentId !== undefined ||
    !ctx.pairedDeviceId ||
    !ctx.authenticatedCallerFingerprint ||
    !ctx.connectionId ||
    ctx.signal?.aborted ||
    ctx.connectionSignal?.aborted
  ) {
    throw new OrchestrationError(
      'mail_requires_server_pairing',
      'An authenticated runtime pairing is required.'
    )
  }
  return {
    deviceId: ctx.pairedDeviceId,
    fingerprint: ctx.authenticatedCallerFingerprint,
    connectionId: ctx.connectionId
  }
}

export function requireProjectProfile(runtime: OrcaRuntimeService) {
  const store = runtime.requireStore()
  const profileDirectory = store.getProfileStorageDirectory?.()
  if (!profileDirectory) {
    throw new OrchestrationError('runtime_unavailable', 'The local Orca profile is unavailable.')
  }
  return { store, profileDirectory }
}

export function listenerKey(deviceId: string, installationId: string): string {
  return JSON.stringify([deviceId, installationId])
}

export function revisionKey({
  deviceId,
  fingerprint,
  installationId
}: ProjectSessionListener): string {
  return JSON.stringify([deviceId, fingerprint, installationId])
}

export function registerProjectSessionListener(ctx: RpcContext, client: ClientIdentity) {
  const pairing = pairingFor(ctx)
  const profile = requireProjectProfile(ctx.runtime)
  const listeners = listenersFor(ctx.runtime)
  const key = listenerKey(pairing.deviceId, client.installationId)
  let listener = listeners.get(key)
  if (
    !listener ||
    listener.fingerprint !== pairing.fingerprint ||
    listener.connectionId !== pairing.connectionId ||
    listener.instanceId !== client.instanceId ||
    listener.store !== profile.store ||
    listener.profileDirectory !== profile.profileDirectory
  ) {
    const previousSnapshot =
      listener?.fingerprint === pairing.fingerprint &&
      listener.store === profile.store &&
      listener.profileDirectory === profile.profileDirectory
        ? (listener.snapshot ?? listener.previousSnapshot)
        : undefined
    listener = { ...profile, ...pairing, ...client, token: randomUUID(), previousSnapshot }
    listeners.set(key, listener)
  }
  return listener.token
}

export function forgetProjectSessionConnection(runtime: OrcaRuntimeService, connectionId: string) {
  for (const listener of listenerRegistries.get(runtime)?.values() ?? []) {
    if (listener.connectionId === connectionId) {
      listener.connectionId = null
    }
  }
}

export function forgetProjectSessionDevice(runtime: OrcaRuntimeService, deviceId: string) {
  const listeners = listenerRegistries.get(runtime)
  if (!listeners) {
    return
  }
  for (const [key, listener] of listeners.entries()) {
    if (listener.deviceId === deviceId) {
      listeners.delete(key)
    }
  }
}
