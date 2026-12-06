import { performance } from 'node:perf_hooks'
import { BoundedMap } from '../../shared/collections/bounded-map'
import { PROJECT_MAIL_ACK_MAX_ITEMS } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import {
  ProjectClientPullSchema,
  type ProjectClientPullReply
} from '../../shared/cross-host-project-sessions/project-session-pull'
import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import type { RpcContext } from '../runtime/rpc/core'
import { waitForPeerMail } from '../runtime/orchestration/federation/peer-mail/peer-mail-waiters'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import {
  listenerKey,
  listenersFor,
  pairingFor,
  projectSessionSnapshotIsCurrent,
  requireProjectProfile,
  revisionKey
} from './project-session-listener-registry'
import { inProjectSessionRevisionOrder } from './project-session-revision-store'
import {
  readProjectClientMailBatchBindings,
  takeProjectClientMailBatch
} from './project-client-mail-queue'
import {
  currentProjectMailMemberRef,
  prepareProjectMailWorkspace,
  readProjectMailRecipient
} from './project-mail-current-workspace'

const mailBatchOffsets = new WeakMap<RpcContext['runtime'], BoundedMap<string, number>>()

function offsetsFor(runtime: RpcContext['runtime']) {
  let offsets = mailBatchOffsets.get(runtime)
  if (!offsets) {
    offsets = new BoundedMap({ maxEntries: 1_024 })
    mailBatchOffsets.set(runtime, offsets)
  }
  return offsets
}

export async function pullProjectClientMail(
  ctx: RpcContext,
  input: unknown,
  accepted: ProjectClientPullReply,
  holdBack?: ReadonlySet<string>
) {
  const parsed = ProjectClientPullSchema.safeParse(input)
  if (
    accepted.kind !== 'accepted' ||
    !parsed.success ||
    parsed.data.kind === 'revoke' ||
    parsed.data.snapshotSeq !== accepted.snapshotSeq
  ) {
    return []
  }
  const { installationId, instanceId } = parsed.data
  const { deviceId, fingerprint, connectionId } = pairingFor(ctx)
  const listeners = listenersFor(ctx.runtime)
  const key = listenerKey(deviceId, installationId)
  const listener = listeners.peek(key)
  if (
    !listener ||
    listener.connectionId !== connectionId ||
    listener.fingerprint !== fingerprint ||
    listener.instanceId !== instanceId ||
    listener.token !== accepted.listenerToken ||
    !listener.snapshot?.takesProjectMail
  ) {
    return []
  }
  const db = ctx.runtime.getOrchestrationDb()
  const sessionScope = listener.snapshot
  const sameProject = (binding: ProjectMailBinding) =>
    binding.grantRevision === sessionScope.grantRevision &&
    sessionScope.sessions.some(
      ({ address, miniMemberRef, dboxMatches }) =>
        address === binding.mini.address &&
        miniMemberRef === binding.mini.memberRef &&
        dboxMatches.some(({ memberRef }) => memberRef === binding.dbox.memberRef)
    )
  const selection = {
    pairing: { deviceId, fingerprint, installationId },
    holdBack,
    limit: PROJECT_MAIL_ACK_MAX_ITEMS,
    admits: sameProject
  }
  const offsets = offsetsFor(ctx.runtime)
  const offset = offsets.peek(key) ?? 0
  const candidates = readProjectClientMailBatchBindings(db, { ...selection, offset })
  offsets.set(
    key,
    candidates.length === PROJECT_MAIL_ACK_MAX_ITEMS ? offset + candidates.length : 0
  )
  const senders = new Set(candidates.map(({ dbox }) => dbox.address))
  const workspaces = new Map<string, Awaited<ReturnType<typeof prepareProjectMailWorkspace>>>()
  for (const sender of senders) {
    if (ctx.signal?.aborted || ctx.connectionSignal?.aborted) {
      return []
    }
    workspaces.set(
      sender,
      await prepareProjectMailWorkspace(ctx.runtime, db, sender).catch(() => undefined)
    )
  }
  return inProjectSessionRevisionOrder(listener.profileDirectory, (revisions) => {
    if (ctx.signal?.aborted || ctx.connectionSignal?.aborted) {
      return []
    }
    const { store, profileDirectory } = requireProjectProfile(ctx.runtime)
    const snapshot = listener.snapshot
    const revision = revisions.get(revisionKey(listener))
    if (
      listeners.peek(key) !== listener ||
      listener.connectionId !== connectionId ||
      ctx.runtime.getOrchestrationDb() !== db ||
      listener.store !== store ||
      listener.profileDirectory !== profileDirectory ||
      snapshot !== sessionScope ||
      !projectSessionSnapshotIsCurrent(snapshot, performance.now()) ||
      snapshot.grantRevision !== accepted.grantRevision ||
      snapshot.snapshotSeq !== accepted.snapshotSeq ||
      snapshot.digest !== accepted.digest ||
      snapshot.projectSetHash !== accepted.projectSetHash ||
      snapshot.projectSetHash !== readOwnProjectSessionCatalogVersion(ctx.runtime).projectSetHash ||
      revision?.highestRevision !== snapshot.grantRevision ||
      revision.revokedThrough >= snapshot.grantRevision
    ) {
      return []
    }
    return takeProjectClientMailBatch(db, { ...selection, offset }, (binding) => {
      const prepared = workspaces.get(binding.dbox.address)
      if (!prepared) {
        return false
      }
      try {
        const sender = readProjectMailRecipient(ctx.runtime, db, binding.dbox.address)
        return (
          sender.kind === 'recipient' &&
          currentProjectMailMemberRef(ctx.runtime, prepared, sender) === binding.dbox.memberRef
        )
      } catch {
        return false
      }
    })
  })
}

export async function projectMailPullItems(
  ctx: RpcContext,
  input: unknown,
  accepted: ProjectClientPullReply,
  waitMs: number,
  holdBack?: readonly string[]
) {
  const held = new Set(holdBack)
  const deadline = Date.now() + waitMs
  const db = ctx.runtime.getOrchestrationDb()
  let items = await pullProjectClientMail(ctx, input, accepted, held)
  while (!items.length && Date.now() < deadline && !ctx.signal?.aborted) {
    await waitForPeerMail(db.db, deadline - Date.now(), ctx.signal)
    items = await pullProjectClientMail(ctx, input, accepted, held)
  }
  return items
}
