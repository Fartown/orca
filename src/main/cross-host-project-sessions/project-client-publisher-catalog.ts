import { performance } from 'node:perf_hooks'
import * as z from 'zod'
import { projectGroupingCatalogSchema } from '../../shared/cross-host-project-sessions/project-grouping-catalog'
import {
  PROJECT_SESSION_LEASE_MS,
  projectSessionMemberRef
} from '../../shared/cross-host-project-sessions/project-session-pull'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { ReadyOrchestrationEnvironmentTransport } from '../runtime/orchestration/federation/environment-transport'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  buildProjectClientSessionSnapshot,
  projectClientSessionMatches
} from './project-client-session-snapshot'
import { withProjectMemberScope } from './project-member-worktree-scope'
import {
  projectSessionCatalogChangeSignal,
  readOwnProjectSessionCatalogVersion
} from './project-session-catalog'

const RemoteStatus = lazyZodSchema(() =>
  z.object({
    orchestrationProjectSessionPull: z.literal(true),
    orchestrationProjectSessionMail: z.literal(true).optional(),
    orchestrationProjectSessionPty: z.literal(true).optional(),
    orchestrationProjectMailScope: z.literal(true).optional()
  })
)

const RemoteCatalog = lazyZodSchema(() =>
  projectGroupingCatalogSchema.extend({
    listenerToken: z.string().min(1).max(256),
    projectSetHash: z.string().regex(/^[A-Za-z0-9_-]{43}$/)
  })
)

type RemoteCatalog = z.infer<typeof RemoteCatalog>
type RemoteSupport = z.infer<typeof RemoteStatus>
type LocalCatalog = ReturnType<typeof readOwnProjectSessionCatalogVersion>

export class ProjectClientPublisherCatalog {
  private support?: {
    value: RemoteSupport | null
    connection: ReadyOrchestrationEnvironmentTransport
  }
  private remote?: { value: RemoteCatalog; expiresAt: number }
  private local?: { value: LocalCatalog; signal: AbortSignal; expiresAt: number }
  private matched?: {
    remote: RemoteCatalog
    local: LocalCatalog
    value: ReturnType<typeof projectClientSessionMatches>
  }
  private snapshot?: {
    value: ReturnType<typeof buildProjectClientSessionSnapshot>
    matches: NonNullable<ProjectClientPublisherCatalog['matched']>
    scope: AbortSignal | undefined
    pty: boolean
    expiresAt: number
  }

  async readSupport(connection: ReadyOrchestrationEnvironmentTransport, signal: AbortSignal) {
    if (this.support?.connection.isCurrent?.()) {
      return this.support.value
    }
    this.invalidateRemote()
    const status = await connection.call('status.get', undefined, undefined, undefined, { signal })
    if (!status.ok) {
      return undefined
    }
    const value = RemoteStatus.safeParse(status.result).data ?? null
    if (!signal.aborted && connection.isCurrent?.()) {
      this.support = { connection, value }
    }
    return value
  }

  async readRemote(
    connection: ReadyOrchestrationEnvironmentTransport,
    identity: { installationId: string; instanceId: string },
    signal: AbortSignal
  ): Promise<RemoteCatalog | null> {
    if (this.remote && this.remote.expiresAt > performance.now()) {
      return this.remote.value
    }
    const reply = await connection.call(
      'projectSessions.getProjectCatalog',
      identity,
      undefined,
      undefined,
      { signal }
    )
    if (!reply.ok) {
      this.invalidateRemote()
      return null
    }
    const value = RemoteCatalog.parse(reply.result)
    if (!signal.aborted) {
      this.remote = { value, expiresAt: performance.now() + PROJECT_SESSION_LEASE_MS }
    }
    return value
  }

  invalidateRemote(): void {
    this.remote = undefined
  }

  extendRemoteLease(remote: RemoteCatalog): void {
    if (this.remote?.value === remote) {
      this.remote = { value: remote, expiresAt: performance.now() + PROJECT_SESSION_LEASE_MS }
    }
  }

  peekRemote(connection: ReadyOrchestrationEnvironmentTransport): RemoteCatalog | undefined {
    return this.support?.connection.isCurrent?.() === true &&
      connection.isCurrent?.() === true &&
      this.remote &&
      this.remote.expiresAt > performance.now()
      ? this.remote.value
      : undefined
  }

  async readSnapshot(
    runtime: OrcaRuntimeService,
    remote: RemoteCatalog,
    options: { pty: boolean; getActivitySignal: () => AbortSignal | undefined }
  ) {
    const now = performance.now()
    const catalogSignal = projectSessionCatalogChangeSignal(runtime)
    if (this.local?.signal !== catalogSignal || this.local.expiresAt <= now) {
      this.local = {
        value: readOwnProjectSessionCatalogVersion(runtime),
        signal: catalogSignal,
        expiresAt: now + PROJECT_SESSION_LEASE_MS
      }
    }
    const local = this.local.value
    if (this.matched?.remote !== remote || this.matched.local !== local) {
      this.matched = { remote, local, value: projectClientSessionMatches(remote, local) }
    }
    const activity = options.getActivitySignal()
    if (
      this.snapshot?.scope === activity &&
      this.snapshot?.matches === this.matched &&
      this.snapshot.pty === options.pty &&
      this.snapshot.expiresAt > now
    ) {
      return {
        ...this.snapshot.value,
        catalogHash: local.projectSetHash,
        matches: this.matched.value
      }
    }
    const matches = this.matched
    const workspaces = matches.value.size
      ? (
          await withProjectMemberScope(
            (rawHostId, rawRepoId) =>
              matches.value.has(projectSessionMemberRef({ rawHostId, rawRepoId })),
            () =>
              runtime.parts.overview.getWorktreePs(Number.MAX_SAFE_INTEGER, true, false, undefined)
          )
        ).worktrees
      : []
    const value = buildProjectClientSessionSnapshot(
      matches.value,
      workspaces,
      options.pty ? runtime : undefined
    )
    if (!catalogSignal.aborted && !activity?.aborted) {
      this.snapshot = {
        value,
        matches,
        scope: activity,
        pty: options.pty,
        expiresAt: now + PROJECT_SESSION_LEASE_MS / 3
      }
    }
    return { ...value, catalogHash: local.projectSetHash, matches: matches.value }
  }
}
