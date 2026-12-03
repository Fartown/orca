import * as z from 'zod'

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('send'), recipientRef: z.string().min(1) }),
  z.object({ kind: z.literal('reply'), messageId: z.string().min(1) })
])

const draft = z.object({
  title: z.string(),
  target,
  pending: z.object({ requestId: z.string().min(1), text: z.string() }).optional()
})

export type MobileMentionDraft = z.infer<typeof draft>

export function parseMentionDraft(value: unknown): MobileMentionDraft | undefined {
  return value === undefined ? undefined : draft.safeParse(value).data
}
