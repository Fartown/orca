import type { ProjectMailBinding } from '../../shared/cross-host-project-sessions/project-mail-binding'
import type { ProjectMailScopeVerdict } from '../../shared/cross-host-project-sessions/project-mail-scope'
import type {
  ProjectClientPull,
  ProjectClientPullReply
} from '../../shared/cross-host-project-sessions/project-session-pull'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { checkProjectClientMailScope } from './project-client-mail-scope'
import type { ProjectClientPublisherCatalog } from './project-client-publisher-catalog'
import type { sendProjectClientSessionPull } from './project-client-session-pull'
import { projectSessionSnapshotDigest } from './project-session-snapshot-digest'

type SnapshotPublisher = {
  catalog: ProjectClientPublisherCatalog
  snapshotSeq: number
  accepted?: Extract<ProjectClientPullReply, { kind: 'accepted' }>
  scopeChecks?: ProjectMailBinding[]
}

export async function publishProjectClientSnapshot(options: {
  runtime: OrcaRuntimeService
  publisher: SnapshotPublisher
  remote: NonNullable<Awaited<ReturnType<ProjectClientPublisherCatalog['readRemote']>>>
  identity: { installationId: string; instanceId: string }
  activity: AbortSignal
  signal: AbortSignal
  grantRevision: number
  capabilities: { mail: boolean; pty?: true; scope?: true }
  pull: (
    action: ProjectClientPull,
    catalogHash: string,
    verdicts?: readonly ProjectMailScopeVerdict[]
  ) => ReturnType<typeof sendProjectClientSessionPull>
}) {
  const {
    runtime,
    publisher,
    remote,
    identity,
    activity,
    signal,
    grantRevision,
    capabilities,
    pull
  } = options
  const takesPtyMail = (capabilities.mail && capabilities.pty) || undefined
  const { sessions, moreSessions, catalogHash, matches } = await publisher.catalog.readSnapshot(
    runtime,
    remote,
    {
      pty: takesPtyMail === true,
      getActivitySignal: () => activity
    }
  )
  const digest = projectSessionSnapshotDigest(sessions, moreSessions, takesPtyMail)
  const version = {
    listenerToken: remote.listenerToken,
    grantRevision,
    projectSetHash: remote.projectSetHash,
    snapshotSeq: ++publisher.snapshotSeq,
    digest
  }
  const latest = publisher.accepted
  const canOmit =
    latest?.listenerToken === version.listenerToken &&
    latest.projectSetHash === version.projectSetHash &&
    latest.grantRevision === version.grantRevision &&
    latest.digest === version.digest
  const scopeVerdicts =
    capabilities.scope && capabilities.mail
      ? await checkProjectClientMailScope(
          runtime,
          publisher.scopeChecks ?? [],
          matches,
          grantRevision,
          signal
        )
      : undefined
  const received = await pull(
    canOmit
      ? { ...identity, ...version, kind: 'unchanged' }
      : { ...identity, ...version, kind: 'snapshot', sessions, moreSessions, takesPtyMail },
    catalogHash,
    scopeVerdicts
  )
  const accepted = received?.projectSessions
  if (accepted?.kind !== 'accepted') {
    return received ? { kind: accepted?.kind, received, version } : null
  }
  if (
    signal.aborted ||
    accepted.listenerToken !== version.listenerToken ||
    accepted.grantRevision !== version.grantRevision ||
    accepted.projectSetHash !== version.projectSetHash ||
    accepted.snapshotSeq !== version.snapshotSeq ||
    accepted.digest !== version.digest
  ) {
    return null
  }
  return { kind: 'accepted' as const, accepted, received, version }
}
