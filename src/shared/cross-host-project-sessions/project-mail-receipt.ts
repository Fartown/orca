export type ProjectMailQueuedReceipt = {
  message: { id: string }
  conversationId: string
  delivery: 'queued'
}
