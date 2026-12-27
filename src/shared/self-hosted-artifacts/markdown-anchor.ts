import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import type { ArtifactShareComment } from './artifact-share-comments-contract'

const Digest = lazyZodSchema(() => z.string().regex(/^[0-9a-f]{64}$/))

export const MarkdownEvidence = lazyZodSchema(() =>
  z.object({
    repeated: z.boolean(),
    span: Digest.optional(),
    repeatedInBlockOnly: z.literal(true).optional(),
    ambiguousAtCapture: z.literal(true).optional(),
    length: z.number().int().positive().max(100_000_000),
    digest: Digest,
    block: Digest.optional(),
    before: Digest.optional(),
    after: Digest.optional(),
    original: z
      .object({
        startLine: z.number().int().positive(),
        endLine: z.number().int().positive(),
        quote: z.string().max(2000).optional()
      })
      .optional()
  })
)

export const MarkdownImport = lazyZodSchema(() =>
  z.object({
    version: z.string().datetime(),
    fingerprint: Digest,
    detached: z.boolean().optional(),
    anchor: MarkdownEvidence.extend({
      prefix: z.string().max(64).optional(),
      suffix: z.string().max(64).optional(),
      heading: z.string().max(160).optional()
    }).optional()
  })
)
export type MarkdownImport = z.infer<typeof MarkdownImport>

type Location = Pick<ArtifactShareComment, 'startLine' | 'endLine' | 'quote' | 'anchorContext'>

export function moveMarkdownPosition(previous: Location, next: Location): Location {
  const current = next.anchorContext?.markdown
  if (!current) {
    throw new Error('Missing selection')
  }
  const original = previous.anchorContext?.markdown?.original ?? {
    startLine: previous.startLine,
    endLine: previous.endLine,
    quote: previous.quote
  }
  return { ...next, anchorContext: { ...next.anchorContext, markdown: { ...current, original } } }
}
