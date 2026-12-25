import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

function defineEvidence() {
  const Digest = z.string().regex(/^[0-9a-f]{64}$/)
  const Index = z.number().int().min(0).max(100_000_000)
  const Point = z.object({
    path: z.array(Index).max(128),
    tag: z.string().min(1).max(128),
    key: Digest.optional(),
    ownKey: z.boolean().optional(),
    offset: Index
  })

  const Ratio = z.number().min(0).max(1)
  const Region = z
    .object({
      x: Ratio,
      y: Ratio,
      width: Ratio.positive(),
      height: Ratio.positive(),
      layout: Digest
    })
    .refine((r) => r.x + r.width <= 1.000001 && r.y + r.height <= 1.000001)

  const evidence = z.object({
    version: z.literal(2),
    length: Index.positive(),
    digest: Digest,
    repeated: z.boolean(),
    start: Point,
    end: Point,
    heading: Digest.optional(),
    block: Digest.optional(),
    span: Digest.optional(),
    blockOffset: Index.optional(),
    blockEndOffset: Index.optional(),
    hiddenCopies: Digest.optional(),
    blockIdentity: z.enum(['unique', 'neighbors', 'ambiguous']).optional(),
    before: Digest.optional(),
    after: Digest.optional(),
    element: z.object({ region: Region.optional() }).optional()
  })
  return evidence.extend({
    original: z
      .object({
        startLine: Index,
        endLine: Index,
        quote: z.string().max(2000).optional(),
        anchorContext: z
          .object({
            offset: Index.optional(),
            prefix: z.string().max(64).optional(),
            suffix: z.string().max(64).optional(),
            html: evidence.optional()
          })
          .optional()
      })
      .optional()
  })
}
export const HtmlAnchorEvidence = lazyZodSchema(defineEvidence)
export type HtmlAnchorEvidence = z.infer<typeof HtmlAnchorEvidence>
export type HtmlPoint = HtmlAnchorEvidence['start']

type Location = {
  startLine: number
  endLine: number
  quote?: string
  anchorContext?: { offset?: number; prefix?: string; suffix?: string; html?: HtmlAnchorEvidence }
}

export function moveHtmlPosition(previous: Location, next: Location): Location {
  const current = next.anchorContext?.html
  if (!current) {
    throw new Error('Missing selection')
  }
  const original = previous.anchorContext?.html?.original ?? {
    startLine: previous.startLine,
    endLine: previous.endLine,
    quote: previous.quote,
    anchorContext: previous.anchorContext
  }
  return { ...next, anchorContext: { ...next.anchorContext, html: { ...current, original } } }
}
