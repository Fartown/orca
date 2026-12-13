import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

// Paths are only ever read inside the host's authorized roots, never run as given.
const repoRootPath = () => z.string().min(1, 'Missing repository root path')

const filePath = () =>
  z
    .string()
    .min(1, 'Missing file path')
    .refine((value) => !value.startsWith('-'), 'File path must not start with -')

const commitOid = () => z.string().regex(/^[0-9a-f]{40,64}$/i, 'Expected a commit oid')

const memberCheckout = () =>
  z.object({
    memberId: z.string().min(1),
    displayName: z.string(),
    kind: z.enum(['git', 'folder']),
    sourcePath: z.string(),
    checkoutPath: z.string().min(1),
    relativePath: z.string(),
    repoId: z.string().optional(),
    branch: z.string().optional()
  })

export const WorkspaceNestedReposParams = lazyZodSchema(() =>
  z.object({
    workspaceRoot: z.string().min(1, 'Missing workspace root path'),
    explicitMembers: z.array(memberCheckout()).optional(),
    discoverNested: z.boolean().optional()
  })
)

export const RepoFileDiffParams = lazyZodSchema(() =>
  z.object({
    repoRootPath: repoRootPath(),
    filePath: filePath(),
    untracked: z.boolean().optional()
  })
)

export const RepoBranchCompareParams = lazyZodSchema(() =>
  z.object({
    repoRootPath: repoRootPath(),
    worktreeId: z.string().min(1).optional(),
    memberId: z.string().min(1).optional()
  })
)

export const RepoBranchFileDiffParams = lazyZodSchema(() =>
  z.object({
    repoRootPath: repoRootPath(),
    mergeBase: commitOid(),
    headOid: commitOid(),
    filePath: filePath(),
    oldPath: filePath().optional()
  })
)
