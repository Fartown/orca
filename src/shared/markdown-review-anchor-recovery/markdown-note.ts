import * as z from 'zod'
import type { DiffComment } from '../file-review/diff-comment-types'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const fingerprint = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{64}$/))
export const MarkdownNoteAnchorSchema = lazyZodSchema(() =>
  z.object({
    prefix: z.string().optional(),
    suffix: z.string().optional(),
    heading: z.string().optional(),
    repeated: z.boolean().optional(),
    repeatedInBlockOnly: z.literal(true).optional(),
    ambiguousAtCapture: z.literal(true).optional(),
    before: fingerprint.optional(),
    after: fingerprint.optional(),
    block: fingerprint.optional(),
    span: fingerprint.optional(),
    digest: fingerprint.optional(),
    length: z.number().int().positive().optional(),
    /** Which one it is of the blocks without words that show the same. */
    copies: z
      .object({ nth: z.number().int().nonnegative(), of: z.number().int().positive() })
      .optional(),
    original: z
      .object({
        startLine: z.number().int().nonnegative(),
        endLine: z.number().int().nonnegative(),
        quote: z.string().optional()
      })
      .optional()
  })
)
export type MarkdownNoteAnchor = z.infer<typeof MarkdownNoteAnchorSchema>

type ImportedNote = DiffComment & { markdownImport?: { anchor?: MarkdownNoteAnchor } }
export function markdownNoteAnchor(comment: ImportedNote) {
  return comment.markdownAnchor ?? comment.markdownImport?.anchor
}

export function sameMarkdownPosition(
  a: MarkdownNoteAnchor | undefined,
  b: MarkdownNoteAnchor | undefined
): boolean {
  if (a === b) {
    return true
  }
  if (!a || !b) {
    return false
  }
  return (
    a.heading === b.heading &&
    a.prefix === b.prefix &&
    a.suffix === b.suffix &&
    a.repeated === b.repeated &&
    a.repeatedInBlockOnly === b.repeatedInBlockOnly &&
    a.ambiguousAtCapture === b.ambiguousAtCapture &&
    a.before === b.before &&
    a.after === b.after &&
    a.block === b.block &&
    a.span === b.span &&
    a.length === b.length &&
    a.digest === b.digest &&
    // A host that does not know of copies saves the rest.
    (!a.copies || !b.copies || (a.copies.nth === b.copies.nth && a.copies.of === b.copies.of)) &&
    a.original?.startLine === b.original?.startLine &&
    a.original?.endLine === b.original?.endLine &&
    a.original?.quote === b.original?.quote
  )
}

export function sameMarkdownRevision(a: DiffComment, b: DiffComment): boolean {
  return (
    a.id === b.id &&
    a.source === b.source &&
    a.filePath === b.filePath &&
    a.createdAt === b.createdAt &&
    a.updatedAt === b.updatedAt &&
    a.sentAt === b.sentAt &&
    a.lineNumber === b.lineNumber &&
    a.startLine === b.startLine &&
    a.selectedText === b.selectedText &&
    a.body === b.body &&
    sameMarkdownPosition(markdownNoteAnchor(a), markdownNoteAnchor(b))
  )
}

export function hasReviewPosition(note: Omit<DiffComment, 'id' | 'createdAt'>): boolean {
  return Boolean(note.markdownAnchor || note.htmlAnchor || note.markdownImport || note.htmlImport)
}
