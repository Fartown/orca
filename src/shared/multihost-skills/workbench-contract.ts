import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const WORKBENCH_MAX_FILES = 4096
export type AgentRuntimeStatus = {
  agent: 'codex' | 'gemini'
  state: 'enabled' | 'disabled' | 'unknown'
  path?: string
  reason?: string
}

export const WorkbenchRequestSchema = lazyZodSchema(() => {
  const scope = z.enum(['global', 'project'])
  const name = z.string().min(1).max(255)
  const agent = z.string().min(1).max(128)
  const version = z.string().regex(/^[a-f0-9]{64}$/)
  const file = z.strictObject({
    path: z.string().min(1).max(1024),
    encoding: z.enum(['utf8', 'base64']),
    content: z.string().max(5592408),
    executable: z.boolean()
  })
  const source = z.union([
    z.literal('canonical'),
    z.literal('head'),
    z.strictObject({ agent }),
    z.strictObject({ snapshot: z.uuid() })
  ])
  return z.discriminatedUnion('action', [
    z.strictObject({ scope, action: z.literal('list') }),
    z.strictObject({ scope, action: z.literal('read'), name, source: source.optional() }),
    z.strictObject({
      scope,
      action: z.literal('apply'),
      name,
      expectedVersion: version.nullable(),
      agent: agent.optional(),
      files: z.array(file).min(1).max(WORKBENCH_MAX_FILES)
    }),
    z.strictObject({
      scope,
      action: z.literal('toggle'),
      name,
      agent,
      enabled: z.boolean(),
      expectedToken: version.optional()
    }),
    z.strictObject({
      scope,
      action: z.literal('setShared'),
      name,
      enabled: z.boolean(),
      expectedVersion: version
    }),
    z.strictObject({
      scope,
      action: z.literal('setAgent'),
      name,
      agent,
      expectedPath: z.string().min(1).max(8192),
      enabled: z.boolean()
    }),
    z.strictObject({
      scope,
      action: z.literal('normalize'),
      name,
      agent,
      expectedVersion: version,
      canonicalVersion: version
    }),
    z.strictObject({ scope, action: z.literal('history'), name }),
    z.strictObject({
      scope,
      action: z.literal('rollback'),
      name,
      snapshot: z.uuid(),
      expectedVersion: version.nullable()
    }),
    z.strictObject({
      scope: z.literal('project'),
      action: z.literal('publish'),
      branch: z.string().min(1).max(1024),
      commit: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)
    }),
    z.strictObject({
      scope,
      action: z.literal('commit'),
      skills: z
        .array(
          z
            .strictObject({
              name,
              expectedVersion: version,
              agents: z.array(agent).max(64).optional(),
              links: z
                .array(
                  z.strictObject({
                    agent,
                    repoRelativePath: z.string().min(1).max(8192),
                    action: z.enum(['link', 'remove'])
                  })
                )
                .max(64)
                .optional()
            })
            .refine((s) => !s.agents || !s.links, 'Select reviewed links or legacy agents')
        )
        .min(1)
        .max(64),
      message: z.string().trim().min(1).max(4096),
      newBranch: z.string().trim().min(1).max(240).optional()
    })
  ])
})
export type WorkbenchRequest = z.infer<typeof WorkbenchRequestSchema>
export type WorkbenchScope = WorkbenchRequest['scope']
export type WorkbenchFile = Extract<WorkbenchRequest, { action: 'apply' }>['files'][number]
export type WorkbenchCommitSkill = Extract<WorkbenchRequest, { action: 'commit' }>['skills'][number]
export type WorkbenchCommitLink = NonNullable<WorkbenchCommitSkill['links']>[number]
export type WorkbenchPlacement = {
  agent: string
  label: string
  trackedLink?: boolean
  repoRelativePath?: string
  nonGitLink?: boolean
  runtime?: AgentRuntimeStatus
  toggleToken?: string
  parkedConflict?: string
  error?: string
  state: 'shared' | 'linked' | 'copy' | 'disabled-copy' | 'absent' | 'external'
  path: string
}
export type WorkbenchSkill = {
  name: string
  canonical: boolean
  sharedEnabled?: boolean
  parkedVersion?: string
  problem?: 'link' | 'unsupported' | 'unreadable'
  placements: WorkbenchPlacement[]
  description: string | null
  version: string | null
  updatedAt: number | null
  fileCount: number
  gitStatus: 'tracked' | 'modified' | 'untracked' | null
  dirtyWorktree: boolean | null
  parkedConflict?: string
  error?: string
}
export type WorkbenchPackage = { name: string; version: string | null; files: WorkbenchFile[] }
export type WorkbenchSnapshot = {
  id: string
  name: string
  createdAt: number
  operation: 'apply' | 'normalize' | 'rollback'
  agent?: string
  version: string | null
}
export type WorkbenchResults = {
  list: {
    root: string
    skills: WorkbenchSkill[]
    warnings: string[]
    historyNames?: string[]
    reviewedCommitLinks?: boolean
    supportsManagement?: boolean
  }
  read: WorkbenchPackage
  apply: WorkbenchPackage
  toggle: WorkbenchSkill
  setShared: WorkbenchSkill
  setAgent: AgentRuntimeStatus
  normalize: WorkbenchSkill
  history: { snapshots: WorkbenchSnapshot[] }
  rollback: WorkbenchPackage
  commit: { commit: string; branch: string }
  publish: { commit: string; branch: string }
}
