import { createHash } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { isProjectMailTerminalAddress } from '../../shared/cross-host-project-sessions/project-mail-address'
import {
  PROJECT_SESSION_LEASE_MS,
  PROJECT_SESSION_SNAPSHOT_MAX_BYTES,
  ProjectClientPullSchema,
  projectSessionMemberRef,
  projectSessionSnapshotContent,
  type ProjectClientPull,
  type ProjectClientPullReply
} from '../../shared/cross-host-project-sessions/project-session-pull'
import { systemPowerGeneration } from '../power/system-power-lifecycle'
import type { RpcContext } from '../runtime/rpc/core'
import {
  settleProjectClientMailOutsideCatalog,
  settleRevokedProjectClientMail
} from './project-client-mail-queue'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import { inProjectSessionRevisionOrder } from './project-session-revision-store'

import {
  listenerKey,
  listenersFor,
  pairingFor,
  projectSessionSnapshotIsCurrent,
  requireProjectProfile,
  revisionKey
} from './project-session-listener-registry'

type SnapshotAction = Extract<ProjectClientPull, { kind: 'snapshot' | 'unchanged' }>
const rejected = { kind: 'rejected' } as const

function matchesCurrentCatalog(
  action: Extract<ProjectClientPull, { kind: 'snapshot' }>,
  catalog: ReturnType<typeof readOwnProjectSessionCatalogVersion>
): boolean {
  const content = projectSessionSnapshotContent(
    action.sessions,
    action.moreSessions,
    action.takesPtyMail
  )
  if (
    Buffer.byteLength(content, 'utf8') > PROJECT_SESSION_SNAPSHOT_MAX_BYTES ||
    createHash('sha256').update(content).digest('base64url') !== action.digest
  ) {
    return false
  }

  const validMembers = new Set(catalog.members.map(projectSessionMemberRef))
  const addresses = new Set<string>()
  for (const session of action.sessions) {
    if (
      addresses.has(session.address) ||
      (!action.takesPtyMail && isProjectMailTerminalAddress(session.address))
    ) {
      return false
    }
    addresses.add(session.address)
    const matches = new Set<string>()
    for (const { memberRef } of session.dboxMatches) {
      if (!validMembers.has(memberRef) || matches.has(memberRef)) {
        return false
      }
      matches.add(memberRef)
    }
  }
  return true
}

function accepted({
  listenerToken,
  grantRevision,
  projectSetHash,
  snapshotSeq,
  digest
}: SnapshotAction): ProjectClientPullReply {
  return { kind: 'accepted', listenerToken, grantRevision, projectSetHash, snapshotSeq, digest }
}

export async function acceptProjectClientPull(
  ctx: RpcContext,
  input: unknown,
  takesProjectMail = false
): Promise<ProjectClientPullReply> {
  try {
    const { deviceId, fingerprint, connectionId } = pairingFor(ctx)
    const parsed = ProjectClientPullSchema.safeParse(input)
    if (!parsed.success) {
      return rejected
    }
    const action = parsed.data
    const listeners = listenersFor(ctx.runtime)
    const key = listenerKey(deviceId, action.installationId)
    const listener = listeners.get(key)
    if (
      !listener ||
      listener.fingerprint !== fingerprint ||
      listener.connectionId !== connectionId ||
      listener.instanceId !== action.instanceId ||
      listener.token !== action.listenerToken
    ) {
      return action.kind === 'revoke'
        ? rejected
        : {
            kind: 'resync',
            projectSetHash: readOwnProjectSessionCatalogVersion(ctx.runtime).projectSetHash
          }
    }
    return await inProjectSessionRevisionOrder(
      listener.profileDirectory,
      async (revisions, save) => {
        const assertCurrent = () => {
          ctx.signal?.throwIfAborted()
          ctx.connectionSignal?.throwIfAborted()
          const profile = requireProjectProfile(ctx.runtime)
          if (
            listeners.peek(key) !== listener ||
            listener.connectionId !== connectionId ||
            listener.store !== profile.store ||
            listener.profileDirectory !== profile.profileDirectory
          ) {
            throw new Error('The project sharing listener changed.')
          }
        }
        assertCurrent()
        const { grantRevision, listenerToken } = action
        const binding = revisionKey(listener)
        let watermark = revisions.get(binding)
        const highestRevision = watermark?.highestRevision ?? 0
        const revokedThrough = watermark?.revokedThrough ?? 0

        if (action.kind === 'revoke' && grantRevision > revokedThrough) {
          if (listener.snapshot && listener.snapshot.grantRevision <= grantRevision) {
            listener.previousSnapshot = listener.snapshot
            listener.snapshot = undefined
          }
          watermark = {
            binding,
            highestRevision: Math.max(highestRevision, grantRevision),
            revokedThrough: grantRevision,
            pendingRevokedThrough: grantRevision
          }
          revisions.set(binding, watermark)
          await save(assertCurrent)
          assertCurrent()
        }
        if (watermark?.pendingRevokedThrough !== undefined) {
          const notices = settleRevokedProjectClientMail(
            ctx.runtime.getOrchestrationDb(),
            { deviceId, fingerprint, installationId: listener.installationId },
            watermark.pendingRevokedThrough
          )
          for (const notice of notices) {
            ctx.runtime.notifyMessageArrived(notice.to_handle, notice.type)
          }
          const { pendingRevokedThrough: _settled, ...committed } = watermark
          revisions.set(binding, committed)
          await save(assertCurrent)
          assertCurrent()
        }
        if (action.kind === 'revoke') {
          return { kind: 'revoked', listenerToken, grantRevision }
        }
        if (grantRevision <= revokedThrough || grantRevision < highestRevision) {
          return rejected
        }

        const catalog = readOwnProjectSessionCatalogVersion(ctx.runtime)
        const resync = { kind: 'resync', projectSetHash: catalog.projectSetHash } as const
        if (action.projectSetHash !== catalog.projectSetHash) {
          return resync
        }
        if (takesProjectMail && listener.snapshot?.projectSetHash !== catalog.projectSetHash) {
          for (const notice of settleProjectClientMailOutsideCatalog(
            ctx.runtime.getOrchestrationDb(),
            { deviceId, fingerprint, installationId: listener.installationId },
            new Set(catalog.members.map(projectSessionMemberRef))
          )) {
            ctx.runtime.notifyMessageArrived(notice.to_handle, notice.type)
          }
        }

        const current = listener.snapshot
        const snapshot = current?.grantRevision === grantRevision ? current : undefined
        if (snapshot && action.snapshotSeq < snapshot.snapshotSeq) {
          return rejected
        }
        if (action.kind === 'snapshot' && !matchesCurrentCatalog(action, catalog)) {
          return rejected
        }
        if (
          action.kind === 'unchanged' &&
          (!snapshot ||
            !projectSessionSnapshotIsCurrent(snapshot, performance.now()) ||
            snapshot.digest !== action.digest ||
            snapshot.projectSetHash !== action.projectSetHash)
        ) {
          return resync
        }
        if (snapshot && action.snapshotSeq === snapshot.snapshotSeq) {
          return action.digest === snapshot.digest &&
            action.projectSetHash === snapshot.projectSetHash
            ? accepted(action)
            : rejected
        }

        const content = action.kind === 'snapshot' ? action : snapshot
        if (!content) {
          return resync
        }
        if (grantRevision > highestRevision) {
          revisions.set(binding, { binding, highestRevision: grantRevision, revokedThrough })
          await save(assertCurrent)
          assertCurrent()
          const currentHash = readOwnProjectSessionCatalogVersion(ctx.runtime).projectSetHash
          if (currentHash !== action.projectSetHash) {
            return { kind: 'resync', projectSetHash: currentHash }
          }
        }
        if (current && action.digest !== current.digest && action.kind === 'snapshot') {
          listener.previousSnapshot = current
        }
        listener.snapshot = {
          grantRevision,
          projectSetHash: action.projectSetHash,
          snapshotSeq: action.snapshotSeq,
          digest: action.digest,
          sessions: content.sessions,
          moreSessions: content.moreSessions,
          expiresAt: performance.now() + PROJECT_SESSION_LEASE_MS,
          powerGeneration: systemPowerGeneration(),
          takesProjectMail,
          takesPtyMail: content.takesPtyMail,
          receivedAt: Date.now()
        }
        return accepted(action)
      }
    )
  } catch {
    // A project-specific persistence/authentication failure must not fail the same pull's Bot branch.
    return rejected
  }
}

/** Project mail rides only an accepted pull that asked for it; its reader loads on first use. */
export async function projectMailItemsForPull(
  ctx: RpcContext,
  params: {
    projectMail?: unknown
    projectSessions?: unknown
    holdBack?: readonly string[]
    projectMailScope?: unknown
  },
  reply: ProjectClientPullReply | undefined,
  waitMs: number
) {
  if (!params.projectMail || reply?.kind !== 'accepted') {
    return {}
  }
  const { projectMailPullItems } = await import('./project-client-mail-pull')
  return projectMailPullItems(ctx, params, reply, waitMs)
}

/** An ack without a project part keeps the reply older clients expect. */
export async function withProjectMailAcknowledgments(
  ctx: RpcContext,
  projectMail: unknown,
  acknowledged: number
) {
  if (projectMail === undefined) {
    return { acknowledged }
  }
  const { acceptProjectMailAcknowledgments } = await import('./project-client-mail-ack-rpc')
  return {
    acknowledged,
    projectMailAcknowledgments: acceptProjectMailAcknowledgments(ctx, projectMail)
  }
}
