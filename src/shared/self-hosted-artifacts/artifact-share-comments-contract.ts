import { z } from 'zod'
import { MarkdownNoteAnchorSchema } from '../markdown-review-anchor-recovery/markdown-note'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { MarkdownEvidence } from './markdown-anchor'
import { HtmlAnchorEvidence } from './html-anchor'
import { ArtifactShareFileRequest, ArtifactShareHostLabel } from './artifact-share-contract'

export const ARTIFACT_SHARE_COMMENT_LIMITS = {
  author: 64,
  body: 4_000,
  /** As long as a reply in Orca may be. */
  reply: 5_000,
  repliesPerComment: 200,
  /** The exact text a reader selected; Orca highlights it in the page and in the review note. */
  quote: 2_000,
  /** Surrounding visible text kept for disambiguation and fuzzy relocation after edits. */
  anchorContextText: 64,
  anchorHeading: 160,
  perFile: 500,
  requestBytes: 32 * 1024
} as const

/** Optional surrounding context that keeps comments anchored across repeated text and edits. */
export const ArtifactShareCommentAnchorContext = z.lazy(() =>
  z.object({
    html: HtmlAnchorEvidence.optional(),
    markdown: MarkdownEvidence.optional(),
    image: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    offset: z.number().int().nonnegative().optional(),
    prefix: z.string().trim().max(ARTIFACT_SHARE_COMMENT_LIMITS.anchorContextText).optional(),
    suffix: z.string().trim().max(ARTIFACT_SHARE_COMMENT_LIMITS.anchorContextText).optional(),
    heading: z.string().trim().max(ARTIFACT_SHARE_COMMENT_LIMITS.anchorHeading).optional()
  })
)
export type ArtifactShareCommentAnchorContext = z.infer<typeof ArtifactShareCommentAnchorContext>

/** Readers post to `/_share/comments/<token>/<path>`; the page shares the path after its own token. */
export const ARTIFACT_SHARE_COMMENTS_SEGMENT = 'comments'
export const ARTIFACT_SHARE_HTML_COMMENTS_SEGMENT = 'html-comments'

// Zero denotes rendered HTML text with no literal source line.
const SourceLine = z.number().int().min(0).max(10_000_000)

export const ArtifactShareCommentInput = z
  .object({
    /** Earlier pages sent a reader's name; the page no longer asks, since a link carries no identity. */
    author: z.string().trim().max(ARTIFACT_SHARE_COMMENT_LIMITS.author).optional(),
    body: z.string().trim().min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.body),
    startLine: SourceLine,
    endLine: SourceLine,
    quote: z.string().trim().max(ARTIFACT_SHARE_COMMENT_LIMITS.quote).optional(),
    anchorContext: ArtifactShareCommentAnchorContext.optional()
  })
  .refine(
    (input) =>
      input.startLine > 0 ||
      (input.endLine === 0 && input.anchorContext?.offset !== undefined && !!input.quote),
    { message: 'Missing HTML anchor' }
  )
  .refine((input) => input.endLine >= input.startLine, { message: 'endLine before startLine' })
export type ArtifactShareCommentInput = z.infer<typeof ArtifactShareCommentInput>

const CommentId = z.string().regex(/^[A-Za-z0-9_-]{16}$/)

/** One answer below a comment. Names never reach the page; `fromReader` is what a reader may change. */
export const ArtifactShareReply = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(200),
    body: z.string().min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.reply),
    createdAt: z.string(),
    updatedAt: z.string().optional(),
    fromReader: z.literal(true).optional()
  })
)
export type ArtifactShareReply = z.infer<typeof ArtifactShareReply>

/** Lines are 1-based, or both zero for rendered HTML with no matching source. */
export const ArtifactShareComment = z.object({
  id: CommentId,
  author: z.string().min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.author).optional(),
  body: z.string().min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.body),
  startLine: SourceLine,
  endLine: SourceLine,
  quote: z.string().max(ARTIFACT_SHARE_COMMENT_LIMITS.quote).optional(),
  anchorContext: ArtifactShareCommentAnchorContext.optional(),
  /** Computed by the file owner on read. The top-level lines remain the saved values. */
  sourceLocation: z
    .object({
      page: z.literal('not-checked'),
      currentSource: z.union([
        z.object({
          state: z.literal('verified'),
          range: z
            .object({
              startLine: SourceLine.min(1),
              endLine: SourceLine.min(1),
              precision: z.literal('text'),
              fileVersion: z.string().regex(/^[0-9a-f]{64}$/)
            })
            .refine((range) => range.startLine <= range.endLine)
        }),
        z.object({
          state: z.enum(['stale', 'unverified']),
          reason: z.enum([
            'changed',
            'ambiguous',
            'no-static-match',
            'legacy',
            'unreadable',
            'too-large',
            'timeout',
            'not-checked'
          ]),
          /** Where its text is with small edits. */
          edited: z.object({ startLine: SourceLine, endLine: SourceLine }).optional()
        })
      ])
    })
    .optional(),
  createdAt: z.string(),
  /** Set when the author edits the text; Orca refreshes the review note it became. */
  updatedAt: z.string().optional(),
  /** Neither of these changes the version that an edit is checked against. */
  replies: z
    .array(ArtifactShareReply)
    .max(ARTIFACT_SHARE_COMMENT_LIMITS.repliesPerComment)
    .optional(),
  resolvedAt: z.string().optional()
})
export type ArtifactShareComment = z.infer<typeof ArtifactShareComment>

export const ArtifactShareCommentList = z.object({ comments: z.array(ArtifactShareComment) })
export type ArtifactShareCommentList = z.infer<typeof ArtifactShareCommentList>

/** `places` are comments kept elsewhere: the computer that holds the file says on which lines they are now. */
export const ArtifactShareCommentsRequest = lazyZodSchema(() =>
  ArtifactShareFileRequest.extend({
    places: z
      .array(
        z.object({
          startLine: SourceLine,
          endLine: SourceLine,
          quote: z.string().max(100_000).optional(),
          anchor: MarkdownNoteAnchorSchema.optional()
        })
      )
      .max(5_000)
      .optional()
  })
)
export type ArtifactShareCommentsRequest = z.infer<typeof ArtifactShareCommentsRequest>

/** Comments on one file, read on the computer that holds it, oldest first. */
export const ArtifactShareCommentsResult = z.object({
  host: ArtifactShareHostLabel,
  comments: z.array(ArtifactShareComment),
  /** One for each of `places`; none from a host that does not know of them, or cannot read the file. */
  noteLines: z
    .array(
      z.object({
        startLine: SourceLine,
        endLine: SourceLine,
        isFound: z.boolean(),
        isEdited: z.boolean().optional()
      })
    )
    .optional()
})
export type ArtifactShareCommentsResult = z.infer<typeof ArtifactShareCommentsResult>

/** Either the listed comments or, with `all`, every comment on the file. */
export const ArtifactShareDeleteCommentsRequest = ArtifactShareFileRequest.extend({
  commentIds: z.array(CommentId).min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.perFile).optional(),
  all: z.literal(true).optional()
})
export type ArtifactShareDeleteCommentsRequest = z.infer<typeof ArtifactShareDeleteCommentsRequest>

export const ArtifactShareOwnerDeleteCommentsRequest = ArtifactShareDeleteCommentsRequest.omit({
  executionHostId: true
})
export type ArtifactShareOwnerDeleteCommentsRequest = z.infer<
  typeof ArtifactShareOwnerDeleteCommentsRequest
>

/** `removedNotes` counts the review notes those comments had become on that computer. */
export const ArtifactShareDeleteCommentsResult = z.object({
  host: ArtifactShareHostLabel,
  deletedComments: z.number().int().min(0),
  removedNotes: z.number().int().min(0)
})
export type ArtifactShareDeleteCommentsResult = z.infer<typeof ArtifactShareDeleteCommentsResult>

export const ArtifactShareCommentEdit = z.object({
  position: z
    .object({
      quote: z.string().trim().min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.quote),
      anchorContext: ArtifactShareCommentAnchorContext,
      range: z
        .object({
          startLine: SourceLine,
          endLine: SourceLine
        })
        .refine((range) => range.endLine >= range.startLine)
        .optional()
    })
    .optional(),
  body: z.string().trim().min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.body)
})

const replyBody = () => z.string().trim().min(1).max(ARTIFACT_SHARE_COMMENT_LIMITS.reply)

/** Applied to the comment as it is stored, so what two readers do at once both stays. */
export const ArtifactShareThreadChange = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    /** The page picks the id, so that sending it again does not add it twice. */
    z.object({
      type: z.literal('reply'),
      replyId: z.string().regex(/^[a-f0-9]{32}$/),
      body: replyBody()
    }),
    z.object({ type: z.literal('edit-reply'), replyId: z.string().max(200), body: replyBody() }),
    z.object({ type: z.literal('remove-reply'), replyId: z.string().max(200) }),
    z.object({ type: z.literal('resolve') }),
    z.object({ type: z.literal('reopen') })
  ])
)
export type ArtifactShareThreadChange = z.infer<typeof ArtifactShareThreadChange>

/** What a reader's add or edit returns: the comment as it is now stored. */
export const ArtifactShareCommentSaved = lazyZodSchema(() =>
  z.object({ comment: ArtifactShareComment })
)
