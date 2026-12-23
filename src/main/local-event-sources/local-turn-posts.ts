// What a local source's conversation is owed: its turn's final answer, an automation's result, a
// bot's reply. Each is written to disk before its provider is asked to post it, and stays there
// until the provider took it, so a quit between the turn's end and the post loses nothing.
import type {
  ConversationEvent,
  ConversationSnapshot
} from '../external-conversations/external-conversation-events'
import {
  isLocalConversation,
  parseLocalConversationId
} from '../../shared/local-event-sources/local-conversation'
import type {
  LocalEventSourcePostOutput,
  LocalSourcePost
} from '../../shared/local-event-sources/local-event-source-contract'
import type { LocalEventSourceProvider } from './local-event-source-provider'
import type { PendingLocalPost } from './local-source-state'

const MAX_PENDING = 200
// A post no provider took in this long answers a thread that has moved on.
const MAX_AGE_MS = 3 * 24 * 60 * 60_000

type TurnEnded = Extract<ConversationEvent, { kind: 'turn-ended' }>

export type LocalTurnPostsDeps = {
  providers(): Promise<readonly LocalEventSourceProvider[]>
  readPending(): PendingLocalPost[]
  writePending(posts: PendingLocalPost[]): void
  /** Settles once what was written is on disk; absent where writes are already durable. */
  persisted?(): Promise<void>
  /** The bot a conversation's chat speaks for, by name, so the provider can sign its posts. */
  botNameOf(conversation: { source: string; externalId: string }): string | undefined
  now(): number
}

/** What a turn's end owes its thread; null when it owes nothing (no words and no failure). */
export function turnEndPost(
  event: TurnEnded,
  botName: string | undefined
): { provider: string; post: LocalSourcePost } | null {
  const target = isLocalConversation(event.conversation)
    ? parseLocalConversationId(event.conversation.externalId)
    : null
  if (!target || event.stateOnly) {
    return null
  }
  const words = event.lastAssistantMessage?.trim() ?? ''
  const kind: LocalSourcePost['kind'] | null = words
    ? 'answer'
    : event.stopReason === 'interruption'
      ? 'interrupted'
      : event.failure
        ? 'failed'
        : null
  if (!kind) {
    return null
  }
  return {
    provider: target.provider,
    post: {
      thread: target.thread,
      // The turn's own start names it; a restart's fence or an untold turn falls back to its end.
      postId: `turn:${event.paneKey}:${event.turnId ?? event.at}`,
      kind,
      text: words,
      ...(botName ? { botName } : {})
    }
  }
}

export class LocalTurnPosts {
  private flushing: Promise<void> | null = null
  private again = false

  constructor(private readonly deps: LocalTurnPostsDeps) {}

  /** The local watch's listener: a turn's end is owed to its thread from here on. */
  readonly heard = (event: ConversationSnapshot | ConversationEvent): void => {
    if (event.kind !== 'turn-ended') {
      return
    }
    const owed = turnEndPost(event, this.deps.botNameOf(event.conversation))
    if (owed) {
      this.queue(owed.provider, owed.post)
    }
  }

  /** Owes `post` to its thread and tries it now. A post already owed (same id) is not owed twice. */
  queue(provider: string, post: LocalSourcePost): void {
    const pending = this.deps.readPending()
    if (
      !pending.some((entry) => entry.provider === provider && entry.post.postId === post.postId)
    ) {
      this.deps.writePending(
        [...pending, { provider, queuedAt: this.deps.now(), post }].slice(-MAX_PENDING)
      )
    }
    void this.flush()
  }

  /** The bot a local conversation answers as, by name, for the provider to sign its posts with. */
  botNameOf(conversation: { source: string; externalId: string }): string | undefined {
    return this.deps.botNameOf(conversation)
  }

  /** A bot's own reply, answered with what the provider said: nothing is owed when it refuses. */
  async reply(provider: string, post: LocalSourcePost): Promise<LocalEventSourcePostOutput> {
    const found = (await this.deps.providers()).find(
      (candidate) => candidate.description.id === provider
    )
    if (!found) {
      return {
        ok: false,
        retry: true,
        message: `No ${provider} provider is running on this computer.`
      }
    }
    return found.post(post)
  }

  /** Tries every owed post, oldest first; one a provider can't take now waits for the next try. */
  flush(): Promise<void> {
    if (this.flushing) {
      this.again = true
      return this.flushing
    }
    this.flushing = this.flushOnce()
      .catch((error: unknown) => console.warn('[local-sources] posting failed', error))
      .finally(() => {
        this.flushing = null
        if (this.again) {
          this.again = false
          void this.flush()
        }
      })
    return this.flushing
  }

  private async flushOnce(): Promise<void> {
    const owed = this.deps.readPending()
    if (owed.length === 0) {
      return
    }
    // On disk before a provider is asked: a quit between its post and our record posts once more
    // (the provider tells repeats by id), never zero times.
    await this.deps.persisted?.()
    const providers = await this.deps.providers()
    const settled = new Set<PendingLocalPost>()
    // A provider that can't post now keeps the rest of its queue in order behind the one it refused.
    const stuck = new Set<string>()
    for (const entry of owed) {
      if (this.deps.now() - entry.queuedAt > MAX_AGE_MS) {
        settled.add(entry)
        continue
      }
      const provider = providers.find((candidate) => candidate.description.id === entry.provider)
      if (!provider || stuck.has(entry.provider)) {
        continue
      }
      let outcome: LocalEventSourcePostOutput
      try {
        outcome = await provider.post(entry.post)
      } catch {
        outcome = { ok: false, retry: true }
      }
      if (outcome.ok || !outcome.retry) {
        settled.add(entry)
        if (!outcome.ok) {
          console.warn(`[local-sources] ${entry.provider} refused a post: ${outcome.message ?? ''}`)
        }
      } else {
        stuck.add(entry.provider)
      }
    }
    if (settled.size > 0) {
      // Read again: a turn may have ended while a provider was posting.
      const done = new Set([...settled].map((entry) => `${entry.provider} ${entry.post.postId}`))
      this.deps.writePending(
        this.deps
          .readPending()
          .filter((entry) => !done.has(`${entry.provider} ${entry.post.postId}`))
      )
    }
  }
}
