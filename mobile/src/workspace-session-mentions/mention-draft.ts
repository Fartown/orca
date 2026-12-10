import * as z from 'zod'
import { translate } from '../i18n/mobile-i18n'

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('send'), recipientRef: z.string().min(1) }),
  z.object({ kind: z.literal('reply'), messageId: z.string().min(1) })
])

const pendingMention = z.object({
  requestId: z.string().min(1),
  text: z.string(),
  generation: z.number().int().nonnegative().optional(),
  revised: z.literal(true).optional()
})
const draft = z.object({
  title: z.string(),
  target,
  pending: pendingMention.optional(),
  previousDelivered: z.literal(true).optional()
})
const savedDraft = draft.extend({ protectedPending: pendingMention.optional() })
const protectedDelivery = draft.pick({ title: true, target: true }).extend({
  requestId: pendingMention.shape.requestId
})

export type MobileMentionDraft = z.infer<typeof draft>

export type PendingMention = NonNullable<MobileMentionDraft['pending']>

export function samePendingMention(a: PendingMention | undefined, b: PendingMention): boolean {
  return (
    a?.requestId === b.requestId &&
    a.text === b.text &&
    a.generation === b.generation &&
    a.revised === b.revised
  )
}

// Both older readers retain the target on a failed send. The prefix cannot be a signed recipient.
const protectedTargetPrefix = 'orca:pending-mention:'

export function parseMentionDraft(
  value: unknown,
  currentText: string
): MobileMentionDraft | undefined {
  const saved = savedDraft.safeParse(value).data
  if (!saved) {
    return undefined
  }
  const { protectedPending, ...parsed } = saved
  const ref = parsed.target.kind === 'send' ? parsed.target.recipientRef : undefined
  if (!ref?.startsWith(protectedTargetPrefix)) {
    return parsed
  }
  try {
    const { title, target, requestId } = protectedDelivery.parse(
      JSON.parse(ref.slice(protectedTargetPrefix.length))
    )
    // Old pages preserve the protected target but discard new fields on their next save.
    const pending =
      protectedPending?.requestId === requestId
        ? protectedPending
        : {
            requestId,
            text: currentText,
            ...(currentText.trim() && { revised: true as const })
          }
    return { title, target, pending }
  } catch {
    return parsed
  }
}

export function savedMentionDraft(
  mention: MobileMentionDraft,
  generation: number | undefined
): z.infer<typeof savedDraft> {
  const pending = mention.pending
  if (!pending || (!pending.revised && pending.generation === generation)) {
    return mention
  }
  const upgrade = translate(
    'chat.permission.newerVersionRequired',
    'This request needs a newer version of Orca.'
  )
  return {
    title: `${mention.title} · ${upgrade}`,
    target: {
      kind: 'send',
      recipientRef:
        protectedTargetPrefix +
        JSON.stringify({
          title: mention.title,
          target: mention.target,
          requestId: pending.requestId
        })
    },
    protectedPending: pending
  }
}

export function restoredMentionDraft(
  mention: MobileMentionDraft | undefined,
  storedGeneration: number | undefined,
  editGeneration: number
): MobileMentionDraft | undefined {
  if (!mention?.pending) {
    return mention
  }
  const pending = mention.pending
  const sameEdit = pending.generation !== undefined && pending.generation === storedGeneration
  return {
    ...mention,
    pending: { ...pending, generation: sameEdit ? editGeneration : editGeneration - 1 }
  }
}

// A pending mention saves the edit it was sent from, so a restore can tell a later edit apart.
export function savedMentionFields(
  draft: { mention?: MobileMentionDraft; editGeneration: number } | undefined
): { mention: MobileMentionDraft | undefined; editGeneration: number | undefined } {
  return {
    mention: draft?.mention,
    editGeneration: draft?.mention?.pending ? draft.editGeneration : undefined
  }
}

export function restoredMentionFields(
  saved: { mention?: MobileMentionDraft; editGeneration?: number },
  currentGeneration: number | undefined
): { mention: MobileMentionDraft | undefined; editGeneration: number } {
  const editGeneration = Math.max((currentGeneration ?? 0) + 1, saved.editGeneration ?? 0)
  return {
    mention: restoredMentionDraft(saved.mention, saved.editGeneration, editGeneration),
    editGeneration
  }
}
