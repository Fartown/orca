// A bot's words into a local source's thread outside a turn's end: `bot reply`, and a run's result
// when its chat did not take the thread. They go to the provider on this machine, never the cloud.
import {
  isLocalConversation,
  parseLocalConversationId
} from '../../shared/local-event-sources/local-conversation'
import type { LocalSourceNote } from '../../shared/local-event-sources/local-event-source-contract'
import { localTurnPosts } from './local-event-sources-runtime'

export type LocalThreadReply = {
  conversation: { source: string; externalId: string }
  /** One id posts at most once, as the provider tells repeats by it. */
  replyId: string
  kind: 'reply' | 'result'
  text: string
  botName?: string
  notes?: LocalSourceNote[]
}

/** Null for a conversation that is not a local source's; else whether the provider posted it. */
export async function replyInLocalThread(
  reply: LocalThreadReply
): Promise<{ ok: true } | { ok: false; error: string } | null> {
  const target = isLocalConversation(reply.conversation)
    ? parseLocalConversationId(reply.conversation.externalId)
    : null
  if (!target) {
    return null
  }
  const posts = localTurnPosts()
  if (!posts) {
    return { ok: false, error: 'local_source_unavailable' }
  }
  const outcome = await posts
    .reply(target.provider, {
      thread: target.thread,
      postId: `${reply.kind}:${reply.replyId}`,
      kind: reply.kind,
      text: reply.text,
      ...(reply.botName ? { botName: reply.botName } : {}),
      ...(reply.notes?.length ? { notes: reply.notes } : {})
    })
    .catch((): { ok: false; retry: boolean; message?: string } => ({ ok: false, retry: true }))
  return outcome.ok
    ? { ok: true }
    : { ok: false, error: outcome.message ?? 'local_source_unavailable' }
}
