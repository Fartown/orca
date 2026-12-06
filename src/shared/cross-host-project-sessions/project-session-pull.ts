import * as z from 'zod'
import { AGENT_STATUS_STATES } from '../agent-status/contracts/agent-status-types'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { ProjectGroupingMember } from './project-grouping-catalog'
import {
  isProjectMailTerminalAddress,
  ProjectMailAddressSchema,
  ProjectMailAgentSessionIdSchema
} from './project-mail-address'

export const PROJECT_SESSION_SNAPSHOT_MAX_SESSIONS = 100
export const PROJECT_SESSION_SNAPSHOT_MAX_BYTES = 32 * 1024
export const PROJECT_SESSION_LEASE_MS = 60_000

const identifier = lazyZodSchema(() => z.string().min(1).max(256))
const memberRef = lazyZodSchema(() => z.string().min(1).max(2048))
const hash = lazyZodSchema(() => z.string().regex(/^[A-Za-z0-9_-]{43}$/))
const summaryLine = lazyZodSchema(() => z.string().min(1).max(500).optional())

export const ProjectCollabSessionSchema = lazyZodSchema(() =>
  z
    .strictObject({
      miniMemberRef: memberRef,
      dboxMatches: z
        .array(
          z.strictObject({
            memberRef,
            matchSource: z.enum(['project_id', 'sidebar_name_group'])
          })
        )
        .min(1)
        .max(PROJECT_SESSION_SNAPSHOT_MAX_BYTES),
      address: ProjectMailAddressSchema,
      orcaSessionId: ProjectMailAgentSessionIdSchema.optional(),
      state: z.enum(AGENT_STATUS_STATES),
      updatedAt: z.int().nonnegative(),
      projectName: summaryLine,
      agentType: summaryLine,
      conversationName: summaryLine,
      taskTitle: summaryLine
    })
    .refine(
      ({ address, orcaSessionId }) =>
        orcaSessionId === undefined || isProjectMailTerminalAddress(address)
    )
)

const identity = { installationId: identifier, instanceId: identifier }
const grant = { listenerToken: identifier, grantRevision: lazyZodSchema(() => z.int().positive()) }
const snapshotVersion = {
  ...grant,
  projectSetHash: hash,
  snapshotSeq: lazyZodSchema(() => z.int().positive()),
  digest: hash
}

export const ProjectClientPullSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({
      ...identity,
      ...snapshotVersion,
      kind: z.literal('snapshot'),
      sessions: z.array(ProjectCollabSessionSchema).max(PROJECT_SESSION_SNAPSHOT_MAX_SESSIONS),
      moreSessions: z.boolean(),
      takesPtyMail: z.literal(true).optional()
    }),
    z.strictObject({ ...identity, ...snapshotVersion, kind: z.literal('unchanged') }),
    z.strictObject({ ...identity, ...grant, kind: z.literal('revoke') })
  ])
)

export const ProjectClientPullReplySchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({ ...snapshotVersion, kind: z.literal('accepted') }),
    z.strictObject({ projectSetHash: hash, kind: z.literal('resync') }),
    z.strictObject({ ...grant, kind: z.literal('revoked') }),
    z.strictObject({ kind: z.literal('rejected') })
  ])
)

export type ProjectCollabSession = z.infer<typeof ProjectCollabSessionSchema>
export type ProjectClientPull = z.infer<typeof ProjectClientPullSchema>
export type ProjectClientPullReply = z.infer<typeof ProjectClientPullReplySchema>

export function projectSessionMemberRef({
  rawHostId,
  rawRepoId
}: Pick<ProjectGroupingMember, 'rawHostId' | 'rawRepoId'>): string {
  return JSON.stringify([rawHostId, rawRepoId])
}

export function projectSessionSnapshotContent(
  sessions: readonly ProjectCollabSession[],
  moreSessions: boolean,
  takesPtyMail?: true
): string {
  return JSON.stringify({
    sessions: sessions.map((session) => ({
      miniMemberRef: session.miniMemberRef,
      dboxMatches: session.dboxMatches.map(({ memberRef, matchSource }) => ({
        memberRef,
        matchSource
      })),
      address: session.address,
      orcaSessionId: session.orcaSessionId,
      state: session.state,
      updatedAt: session.updatedAt,
      projectName: session.projectName,
      agentType: session.agentType,
      conversationName: session.conversationName,
      taskTitle: session.taskTitle
    })),
    moreSessions,
    takesPtyMail
  })
}
