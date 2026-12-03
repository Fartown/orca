import * as z from 'zod'

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('send'), recipientRef: z.string().min(1) }),
  z.object({ kind: z.literal('reply'), messageId: z.string().min(1) })
])

const draft = z.object({
  title: z.string(),
  target,
  pending: z
    .object({ requestId: z.string().min(1), text: z.string(), revised: z.literal(true).optional() })
    .optional()
})

export type MobileMentionDraft = z.infer<typeof draft>

export type PendingMention = NonNullable<MobileMentionDraft['pending']>

export function samePendingMention(a: PendingMention | undefined, b: PendingMention): boolean {
  return a?.requestId === b.requestId && a.text === b.text && a.revised === b.revised
}

export function parseMentionDraft(value: unknown): MobileMentionDraft | undefined {
  return value === undefined ? undefined : draft.safeParse(value).data
}
