export type ProjectMailQueuedReceipt = {
  message: { id: string }
  conversationId: string
  delivery: 'queued'
}

type MessageReceipt = { message: { id: string } } & Partial<
  Pick<ProjectMailQueuedReceipt, 'conversationId' | 'delivery'>
>

/** The receipt line of a queued project send; undefined for any other message receipt. */
export function text(value: MessageReceipt): string | undefined {
  return 'conversationId' in value
    ? `Queued ${value.message.id} in ${value.conversationId}`
    : undefined
}

/** The fields only a queued project send reports; none for any other message receipt. */
export function fields(value: MessageReceipt): { delivery?: 'queued'; conversationId?: string } {
  return 'conversationId' in value
    ? { delivery: value.delivery, conversationId: value.conversationId }
    : {}
}
