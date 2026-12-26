import {
  AgentNameSchema,
  NoteRepliesSchema,
  NoteResolutionSchema
} from '../markdown-reader/note-thread-schema'
import { MarkdownNoteAnchorSchema } from '../markdown-review-anchor-recovery/markdown-note'
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { MarkdownImport } from '../self-hosted-artifacts/markdown-anchor'
import { HtmlAnchorEvidence } from '../self-hosted-artifacts/html-anchor'

export const MobileDiffReviewSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    updatedAt: z.number().finite().optional(),
    completedAt: z.number().finite().optional(),
    files: z.record(
      z.string(),
      z.object({
        key: z.string(),
        filePath: z.string(),
        oldPath: z.string().optional(),
        scope: z.enum(['unstaged', 'staged', 'branch']),
        lastOpenedAt: z.number().finite().optional(),
        lastSeenDiffIdentity: z.string().optional(),
        reviewedAt: z.number().finite().optional(),
        reviewDiffIdentity: z.string().optional()
      })
    )
  })
)

export const DiffCommentSchema = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    worktreeId: z.string(),
    filePath: z.string(),
    source: z.enum(['diff', 'markdown']).optional(),
    htmlAnchor: z
      .object({
        html: HtmlAnchorEvidence.optional(),
        prefix: z.string().max(64).optional(),
        suffix: z.string().max(64).optional(),
        offset: z.number().int().nonnegative().optional()
      })
      .optional(),
    markdownImport: MarkdownImport.optional(),
    htmlImport: z
      .object({
        version: z.string().datetime(),
        fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
        detached: z.boolean().optional()
      })
      .optional(),
    selectedText: z.string().optional(),
    startLine: z.number().int().positive().optional(),
    // 0 is a whole-file note (the phone's File Note; formatDiffComment prints "Scope: file").
    lineNumber: z.number().int().nonnegative(),
    body: z.string(),
    createdAt: z.number().finite(),
    updatedAt: z.number().finite().optional(),
    sentAt: z.number().finite().optional(),
    scope: z.enum(['unstaged', 'staged', 'branch']).optional(),
    oldPath: z.string().optional(),
    diffIdentity: z.string().optional(),
    unstagedDiffContentId: z.string().optional(),
    side: z.literal('modified'),
    markdownAnchor: MarkdownNoteAnchorSchema.optional(),
    replies: NoteRepliesSchema.optional(),
    resolved: NoteResolutionSchema.optional(),
    sentTo: AgentNameSchema.optional()
  })
)

export const DiffCommentDeliverySnapshotSchema = lazyZodSchema(() =>
  DiffCommentSchema.pick({
    markdownAnchor: true,
    id: true,
    htmlAnchor: true,
    htmlImport: true,
    markdownImport: true,
    body: true,
    filePath: true,
    lineNumber: true,
    startLine: true,
    selectedText: true,
    source: true,
    updatedAt: true
  })
)
