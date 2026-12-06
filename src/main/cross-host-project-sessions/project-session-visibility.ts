import { performance } from 'node:perf_hooks'
import type { ProjectClientSessionsListResult } from '../../shared/cross-host-project-sessions/project-client-sessions-list'
import {
  projectSessionMemberRef,
  type ProjectCollabSession
} from '../../shared/cross-host-project-sessions/project-session-pull'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationError } from '../runtime/orchestration/orchestration-error'
import { readOwnProjectSessionCatalogVersion } from './project-session-catalog'
import type { ProjectClientListAnchor } from './project-session-list-anchor'
import {
  listenersFor,
  projectSessionSnapshotIsCurrent,
  requireProjectProfile,
  revisionKey,
  type ProjectSessionListener
} from './project-session-listener-registry'
import {
  inProjectSessionRevisionOrder,
  type ProjectSessionRevision
} from './project-session-revision-store'

type MemberListener = {
  listener: ProjectSessionListener
  snapshot: NonNullable<ProjectSessionListener['snapshot']>
  matches: {
    session: ProjectCollabSession
    matchSource: ProjectCollabSession['dboxMatches'][number]['matchSource']
  }[]
  live: boolean
}

function withProjectSessionMember<T>(
  runtime: OrcaRuntimeService,
  memberRef: string,
  use: (
    listeners: readonly MemberListener[],
    context: {
      state: readonly ProjectSessionListener[]
      projectSetHash: string
      now: number
      revisions: ReadonlyMap<string, ProjectSessionRevision>
    }
  ) => T
): Promise<T> {
  const { store, profileDirectory } = requireProjectProfile(runtime)
  return inProjectSessionRevisionOrder(profileDirectory, (revisions) => {
    const currentProfile = requireProjectProfile(runtime)
    if (currentProfile.store !== store || currentProfile.profileDirectory !== profileDirectory) {
      throw new OrchestrationError('runtime_unavailable', 'The local Orca profile changed.', {
        effectsApplied: false
      })
    }
    const { members, projectSetHash } = readOwnProjectSessionCatalogVersion(runtime)
    if (!members.some((member) => projectSessionMemberRef(member) === memberRef)) {
      throw new OrchestrationError(
        'project_not_found',
        'The workspace is not in the local project catalog.',
        { effectsApplied: false }
      )
    }

    const now = performance.now()
    const state = listenersFor(runtime)
      .values()
      .filter(
        (listener) => listener.store === store && listener.profileDirectory === profileDirectory
      )
    const listeners = state.flatMap((listener) => {
      const snapshot = listener.snapshot
      const revision = revisions.get(revisionKey(listener))
      if (
        !snapshot ||
        snapshot.projectSetHash !== projectSetHash ||
        revision?.highestRevision !== snapshot.grantRevision ||
        revision.revokedThrough >= snapshot.grantRevision
      ) {
        return []
      }

      const matches = snapshot.sessions.flatMap((session) => {
        const match = session.dboxMatches.find((candidate) => candidate.memberRef === memberRef)
        return match ? [{ session, matchSource: match.matchSource }] : []
      })
      return matches.length
        ? [
            {
              listener,
              snapshot,
              matches,
              live: listener.connectionId !== null && projectSessionSnapshotIsCurrent(snapshot, now)
            }
          ]
        : []
    })
    return use(listeners, { state, projectSetHash, now, revisions })
  })
}

export function listClientProjectSessions(
  runtime: OrcaRuntimeService,
  anchor: ProjectClientListAnchor
): Promise<ProjectClientSessionsListResult> {
  return withProjectSessionMember(runtime, projectSessionMemberRef(anchor), (listeners) => ({
    clients: listeners.map(({ listener, snapshot, matches, live }) => ({
      installationId: listener.installationId,
      receivedAt: snapshot.receivedAt,
      status: live ? ('live' as const) : ('stale_offline' as const),
      matchSource: matches.some(({ matchSource }) => matchSource === 'project_id')
        ? ('project_id' as const)
        : ('sidebar_name_group' as const),
      moreSessions: live && snapshot.moreSessions,
      ...(live && snapshot.takesProjectMail && { takesProjectMail: true }),
      sessions: live
        ? matches.map(({ session, matchSource }) => {
            const { dboxMatches: _matches, miniMemberRef: _member, ...summary } = session
            return { ...summary, matchSource }
          })
        : []
    }))
  }))
}

export type ProjectClientMailTarget = {
  deviceId: string
  fingerprint: string
  installationId: string
  grantRevision: number
  miniMemberRef: string
  orcaSessionId?: ProjectCollabSession['orcaSessionId']
  takesPtyMail: boolean
}

export function couldBeProjectClientMailTarget(
  runtime: OrcaRuntimeService,
  installationId: string,
  address: string
): boolean {
  return listenersFor(runtime)
    .values()
    .some(
      (listener) =>
        listener.installationId === installationId &&
        [listener.snapshot, listener.previousSnapshot].some(
          (snapshot) =>
            snapshot?.takesProjectMail &&
            snapshot.sessions.some((session) => session.address === address)
        )
    )
}

export function withProjectClientMailTarget<T>(
  runtime: OrcaRuntimeService,
  query: { installationId: string; address: string; dboxMemberRef: string },
  commit: (target: ProjectClientMailTarget) => T
): Promise<T> {
  return withProjectSessionMember(runtime, query.dboxMemberRef, (listeners, context) => {
    const matches = listeners.flatMap(({ listener, snapshot, matches, live }) => {
      if (!live || listener.installationId !== query.installationId || !snapshot.takesProjectMail) {
        return []
      }
      const match = matches.find(({ session }) => session.address === query.address)
      if (!match) {
        return []
      }
      const { deviceId, fingerprint, installationId } = listener
      return [
        {
          deviceId,
          fingerprint,
          installationId,
          grantRevision: snapshot.grantRevision,
          miniMemberRef: match.session.miniMemberRef,
          orcaSessionId: match.session.orcaSessionId,
          takesPtyMail: snapshot.takesPtyMail === true
        }
      ]
    })
    if (matches.length === 0) {
      const prior = context.state.filter(
        ({ installationId, previousSnapshot }) =>
          installationId === query.installationId &&
          previousSnapshot?.takesProjectMail &&
          previousSnapshot.sessions.some(
            (session) =>
              session.address === query.address &&
              session.dboxMatches.some(({ memberRef }) => memberRef === query.dboxMemberRef)
          )
      )
      const listener = prior.length === 1 ? prior[0] : undefined
      if (listener?.previousSnapshot) {
        const revokedThrough = context.revisions.get(revisionKey(listener))?.revokedThrough ?? 0
        const snapshot = listener.snapshot
        if (!snapshot && revokedThrough >= listener.previousSnapshot.grantRevision) {
          throw new OrchestrationError(
            'project_mail_unauthorized',
            'Sharing was revoked for this paired project session.',
            { effectsApplied: false }
          )
        }
        if (
          snapshot?.takesProjectMail &&
          snapshot.grantRevision === listener.previousSnapshot.grantRevision &&
          snapshot.projectSetHash === context.projectSetHash &&
          listener.connectionId !== null &&
          projectSessionSnapshotIsCurrent(snapshot, context.now) &&
          snapshot.sessions.some(
            (session) =>
              session.address === query.address &&
              !session.dboxMatches.some(({ memberRef }) => memberRef === query.dboxMemberRef)
          )
        ) {
          throw new OrchestrationError(
            'project_mail_scope_changed',
            'The previously shared session now belongs to a different project.',
            { effectsApplied: false }
          )
        }
      }
    }
    if (matches.length !== 1) {
      throw new OrchestrationError(
        'remote_runtime_unavailable',
        'The shared project session is offline or unavailable to this workspace.',
        { effectsApplied: false }
      )
    }
    // Commit before releasing the same lock that serializes grant revocation.
    return commit(matches[0])
  })
}
