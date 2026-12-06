import { performance } from 'node:perf_hooks'
import { BoundedMap } from '../../shared/collections/bounded-map'
import { PROJECT_MAIL_ACK_MAX_ITEMS } from '../../shared/cross-host-project-sessions/project-mail-acknowledgment'
import {
  ProjectClientPullSchema,
  type ProjectClientPullReply
} from '../../shared/cross-host-project-sessions/project-session-pull'
import {
  PROJECT_MAIL_SCOPE_PAGE_SIZE,
  ProjectMailScopeVerdicts,
  type ProjectMailScopeVerdict
} from '../../shared/cross-host-project-sessions/project-mail-scope'
import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import type { RpcContext } from '../runtime/rpc/core'
import { waitForPeerMail } from '../runtime/orchestration/federation/peer-mail/peer-mail-waiters'
import {
  projectSessionCatalogChangeSignal,
  readOwnProjectSessionCatalogVersion
} from './project-session-catalog'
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
  settleProjectClientMailBindings,
  takeProjectClientMailPage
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
  holdBack?: ReadonlySet<string>,
  scopeVerdicts?: readonly ProjectMailScopeVerdict[]
) {
  const empty = { items: [], checks: [] }
  const parsed = ProjectClientPullSchema.safeParse(input)
  if (
    accepted.kind !== 'accepted' ||
    !parsed.success ||
    parsed.data.kind === 'revoke' ||
    parsed.data.snapshotSeq !== accepted.snapshotSeq
  ) {
    return empty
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
    return empty
  }
  const db = ctx.runtime.getOrchestrationDb()
  const sessionScope = listener.snapshot
  const sameProject = (binding: ProjectMailBinding) =>
    binding.grantRevision === sessionScope.grantRevision &&
    sessionScope.sessions.some(
      ({ address, miniMemberRef, dboxMatches, orcaSessionId }) =>
        address === binding.mini.address &&
        (binding.mini.orcaSessionId === undefined ||
          binding.mini.orcaSessionId === orcaSessionId) &&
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
  const senders = new Set(candidates.map(({ dbox }) => dbox.address))
  const workspaces = new Map<string, Awaited<ReturnType<typeof prepareProjectMailWorkspace>>>()
  for (const sender of senders) {
    if (ctx.signal?.aborted || ctx.connectionSignal?.aborted) {
      return empty
    }
    workspaces.set(
      sender,
      await prepareProjectMailWorkspace(ctx.runtime, db, sender).catch(() => undefined)
    )
  }
  const result = await inProjectSessionRevisionOrder(listener.profileDirectory, (revisions) => {
    if (ctx.signal?.aborted || ctx.connectionSignal?.aborted) {
      return empty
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
      return empty
    }
    const scopeKey = `scope:${key}`
    const scopeOffset = offsets.peek(scopeKey) ?? 0
    const verdicts = new Map(
      scopeVerdicts?.map(({ binding, reason }) => [JSON.stringify(binding), reason])
    )
    const currentSenders = new Set<string>()
    for (const binding of candidates) {
      const prepared = workspaces.get(binding.dbox.address)
      if (!prepared) {
        continue
      }
      try {
        const sender = readProjectMailRecipient(
          ctx.runtime,
          db,
          binding.dbox.address,
          binding.dbox.orcaSessionId
        )
        if (sender.kind === 'recipient') {
          const memberRef = currentProjectMailMemberRef(ctx.runtime, prepared, sender)
          if (memberRef === binding.dbox.memberRef) {
            currentSenders.add(JSON.stringify(binding))
          } else if (memberRef !== undefined) {
            verdicts.set(JSON.stringify(binding), 'project_out_of_scope')
          }
        }
      } catch {
        // An unverifiable sender stays queued.
      }
    }
    const notices = verdicts.size
      ? settleProjectClientMailBindings(db, selection.pairing, (binding) =>
          binding.grantRevision === snapshot.grantRevision
            ? verdicts.get(JSON.stringify(binding))
            : undefined
        )
      : []
    const checks = scopeVerdicts
      ? readProjectClientMailBatchBindings(db, {
          ...selection,
          offset: scopeOffset,
          limit: PROJECT_MAIL_SCOPE_PAGE_SIZE,
          admits: (binding) =>
            binding.grantRevision === snapshot.grantRevision && !sameProject(binding)
        })
      : []
    if (scopeVerdicts) {
      offsets.set(
        scopeKey,
        checks.length === PROJECT_MAIL_SCOPE_PAGE_SIZE ? scopeOffset + checks.length : 0
      )
    }
    const { items, nextOffset } = takeProjectClientMailPage(
      db,
      { ...selection, offset },
      (binding) => currentSenders.has(JSON.stringify(binding))
    )
    offsets.set(key, nextOffset)
    return { items, checks, notices }
  })
  for (const notice of 'notices' in result ? result.notices : []) {
    ctx.runtime.notifyMessageArrived(notice.to_handle, notice.type)
  }
  return result
}

export async function projectMailPullItems(
  ctx: RpcContext,
  params: { projectSessions?: unknown; holdBack?: readonly string[]; projectMailScope?: unknown },
  accepted: Extract<ProjectClientPullReply, { kind: 'accepted' }>,
  waitMs: number
) {
  try {
    return await waitForProjectClientMail(
      ctx,
      params.projectSessions,
      accepted,
      waitMs,
      params.holdBack,
      params.projectMailScope
    )
  } catch {
    return {}
  }
}

async function waitForProjectClientMail(
  ctx: RpcContext,
  input: unknown,
  accepted: Extract<ProjectClientPullReply, { kind: 'accepted' }>,
  waitMs: number,
  holdBack?: readonly string[],
  scopeInput?: unknown
) {
  const held = new Set(holdBack)
  let scope = ProjectMailScopeVerdicts.safeParse(scopeInput).data
  const deadline = Date.now() + waitMs
  const db = ctx.runtime.getOrchestrationDb()
  const connectionSignals = [ctx.signal, ctx.connectionSignal].filter(
    (signal): signal is AbortSignal => signal !== undefined
  )
  for (;;) {
    const catalogChanged = projectSessionCatalogChangeSignal(ctx.runtime)
    const { projectSetHash } = readOwnProjectSessionCatalogVersion(ctx.runtime)
    if (projectSetHash !== accepted.projectSetHash) {
      return { projectSessions: { kind: 'resync', projectSetHash } as const }
    }
    const { items, checks } = await pullProjectClientMail(ctx, input, accepted, held, scope)
    if (scope?.length) {
      scope = []
    }
    // A directory event that arrived during async workspace resolution must also invalidate this pull.
    if (catalogChanged.aborted) {
      continue
    }
    if (items.length || checks.length || connectionSignals.some((signal) => signal.aborted)) {
      return { projectMailItems: items, ...(checks.length && { projectMailScopeChecks: checks }) }
    }
    const remaining = deadline - Date.now()
    if (remaining <= 0) {
      return { projectMailItems: [] }
    }
    await waitForPeerMail(db.db, remaining, AbortSignal.any([catalogChanged, ...connectionSignals]))
  }
}
