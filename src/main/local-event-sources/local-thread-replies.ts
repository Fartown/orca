// A bot's words into a local source's thread outside a turn's end: `bot reply`, and a run's result
// when its chat did not take the thread. They go to the provider on this machine, never the cloud.
import {
  isLocalConversation,
  parseLocalConversationId
} from '../../shared/local-event-sources/local-conversation'
import type {
  LocalSourceNote,
  LocalSourcePost
} from '../../shared/local-event-sources/local-event-source-contract'
import { localTurnPosts } from './local-event-sources-runtime'
import type { LocalTurnPosts } from './local-turn-posts'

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
  reply: LocalThreadReply,
  posts: LocalTurnPosts | null = localTurnPosts()
): Promise<{ ok: true } | { ok: false; error: string } | null> {
  const target = isLocalConversation(reply.conversation)
    ? parseLocalConversationId(reply.conversation.externalId)
    : null
  if (!target) {
    return null
  }
  if (!posts) {
    return { ok: false, error: 'local_source_unavailable' }
  }
  const botName = reply.botName ?? posts.botNameOf(reply.conversation)
  const post: LocalSourcePost = {
    thread: target.thread,
    postId: `${reply.kind}:${reply.replyId}`,
    kind: reply.kind,
    text: reply.text,
    ...(botName ? { botName } : {}),
    ...(reply.notes?.length ? { notes: reply.notes } : {})
  }
  // A run's result is owed like a turn's answer: on disk first, and tried again until the provider
  // took it, so a provider that is down or an Orca that quits now loses nothing. Only a bot's own
  // reply is answered with the provider's word, since the bot is there to hear a refusal.
  if (reply.kind === 'result') {
    posts.queue(target.provider, post)
    return { ok: true }
  }
  const outcome = await posts
    .reply(target.provider, post)
    .catch((): { ok: false; retry: boolean; message?: string } => ({ ok: false, retry: true }))
  return outcome.ok
    ? { ok: true }
    : { ok: false, error: outcome.message ?? 'local_source_unavailable' }
}
