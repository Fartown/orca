import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CONNECTOR_CLOUD_SOURCES,
  cloudConversation
} from '../../shared/connectors/connector-cloud-contract'
import { isConnectorTrigger } from '../../shared/automation-event-triggers'
import type { AutomationLocalTrigger } from '../../shared/local-event-sources/automation-local-triggers'
import type {
  LocalEventSourcePollInput,
  LocalEventSourcePollOutput,
  LocalSourcePost
} from '../../shared/local-event-sources/local-event-source-contract'
import { connectorTriggers } from '../connector-cloud/connector-triggers'
import { assertThreadReplies } from '../runtime/integrations/automations/runtime-automation-target'
import type { ConversationEvent } from '../external-conversations/external-conversation-events'
import { LocalEventChecker } from './local-event-checker'
import type { LocalEventSourceProvider } from './local-event-source-provider'
import { LocalSourceStateFile, type PendingLocalPost } from './local-source-state'
import { replyInLocalThread } from './local-thread-replies'
import { LocalTurnPosts } from './local-turn-posts'

const RULE: AutomationLocalTrigger = {
  id: 'on-1',
  source: 'local',
  event: 'event',
  provider: 'tracker',
  kind: 'mentioned',
  in: ['repo-7']
}
const AUTOMATION = {
  id: 'auto-1',
  enabled: true,
  bot: { botId: 'bot-1', runsIn: 'new' as const, resultsTo: 'thread' as const },
  on: [RULE],
  missedRunGraceMinutes: 0
}
const MENTION = {
  key: 'comment-9',
  kind: 'mentioned',
  occurredAt: 1_000,
  thread: 'repo-7:42',
  place: 'repo-7',
  actorId: 'dana',
  text: '@Helper please look'
}

function provider(
  answers: (LocalEventSourcePollOutput | Error)[],
  post: (post: LocalSourcePost) => { ok: true } | { ok: false; retry: boolean } = () => ({
    ok: true
  })
) {
  const polls: LocalEventSourcePollInput[] = []
  const posted: LocalSourcePost[] = []
  const made: LocalEventSourceProvider = {
    description: { id: 'tracker', name: 'Tracker', kinds: ['mentioned'] },
    poll: async (input) => {
      polls.push(input)
      const next = answers.shift() ?? { events: [] }
      if (next instanceof Error) {
        throw next
      }
      return next
    },
    post: async (body) => {
      posted.push(body)
      return post(body)
    }
  }
  return { made, polls, posted }
}

describe('local event sources', () => {
  it('keeps local rules and conversations away from Orca Cloud', () => {
    expect(CONNECTOR_CLOUD_SOURCES).not.toContain('local')
    expect(cloudConversation({ source: 'local', externalId: 'tracker:bot-1:repo-7:42' })).toBeNull()
    expect(isConnectorTrigger(RULE)).toBe(false)
    expect(connectorTriggers([AUTOMATION])).toEqual([])
  })

  it('saves a local rule that answers in its thread without Orca Cloud, and no other', () => {
    const noCloud = () => false
    const thread = AUTOMATION.bot
    expect(() => assertThreadReplies(noCloud, thread, undefined, [RULE])).not.toThrow()
    const slack = { id: 'on-2', source: 'slack' as const, event: 'mentioned' as const }
    expect(() => assertThreadReplies(noCloud, thread, undefined, [RULE, slack])).toThrow()
    expect(() => assertThreadReplies(noCloud, thread, { on: [slack] })).toThrow()
  })

  it('starts a matching rule once per poll and keeps the cursor only after its events ran', async () => {
    const { made, polls } = provider([
      {
        events: [
          MENTION,
          { ...MENTION, key: 'comment-10', place: 'repo-8' },
          { ...MENTION, key: 'own', fromOwner: true }
        ],
        cursor: 'c1'
      },
      new Error('down'),
      { events: [], cursor: 'c2' }
    ])
    const runs: unknown[] = []
    const cursors = new Map<string, string>()
    let now = 0
    let failRun = true
    const checker = new LocalEventChecker({
      providers: async () => [made],
      automations: () => [AUTOMATION],
      bots: () => [{ id: 'bot-1', name: 'Helper' }],
      runForEvent: async (automationId, event) => {
        // A cursor written before the run started would skip the event after a crash here.
        expect(cursors.get('tracker')).toBeUndefined()
        runs.push({ automationId, event })
        if (failRun) {
          failRun = false
          throw new Error('could not start')
        }
      },
      readCursor: (id) => cursors.get(id),
      writeCursor: (id, cursor) => void cursors.set(id, cursor),
      now: () => now
    })

    await checker.tick()
    expect(polls[0]).toEqual({ kinds: ['mentioned'], places: ['repo-7'], mentions: ['Helper'] })
    expect(runs).toEqual([
      {
        automationId: 'auto-1',
        event: {
          triggerId: 'on-1',
          source: 'local',
          event: 'event',
          key: 'tracker:comment-9',
          occurredAt: 1_000,
          local: { provider: 'tracker', kind: 'mentioned' },
          actorId: 'dana',
          place: 'repo-7',
          text: '@Helper please look',
          conversation: { source: 'local', externalId: 'tracker:bot-1:repo-7:42' },
          threadOwner: {
            conversation: { source: 'local', externalId: 'tracker:bot-1:repo-7:42' },
            actsFor: null
          }
        }
      }
    ])
    expect(cursors.get('tracker')).toBe('c1')

    // An outage pauses the provider: the next tick does not ask it again.
    await checker.tick()
    await checker.tick()
    expect(polls).toHaveLength(2)
    expect(checker.standing('tracker')).toEqual({ unavailable: 'error' })
    now = 5 * 60_000
    await checker.tick()
    expect(polls[2]?.cursor).toBe('c1')
    expect(cursors.get('tracker')).toBe('c2')
    expect(checker.standing('tracker')).toBeNull()
  })

  it('owes a turn its post until the provider took it, across a restart', async () => {
    let saved: PendingLocalPost[] = []
    let accept = false
    const { made, posted } = provider([], () =>
      accept ? { ok: true } : { ok: false, retry: true }
    )
    const posts = () =>
      new LocalTurnPosts({
        providers: async () => [made],
        readPending: () => saved,
        writePending: (next) => (saved = next),
        botNameOf: () => 'Helper',
        now: () => 10
      })
    const ended = (extra: Partial<Extract<ConversationEvent, { kind: 'turn-ended' }>>) =>
      ({
        kind: 'turn-ended' as const,
        conversation: { source: 'local' as const, externalId: 'tracker:bot-1:repo-7:42' },
        worktreeId: 'w',
        paneKey: 'chat:s1',
        turnId: 1_000,
        stopReason: 'success' as const,
        at: 2_000,
        ...extra
      }) satisfies ConversationEvent

    const first = posts()
    first.heard(ended({ lastAssistantMessage: 'Done.' }))
    // Heard twice (a watch that restarted): owed once.
    first.heard(ended({ lastAssistantMessage: 'Done.' }))
    first.heard(ended({ turnId: 3_000, stopReason: 'interruption' }))
    // No words and no failure: nothing to say in the thread.
    first.heard(ended({ turnId: 4_000 }))
    await first.flush()
    expect(saved.map(({ post }) => [post.postId, post.kind, post.text])).toEqual([
      ['turn:chat:s1:1000', 'answer', 'Done.'],
      ['turn:chat:s1:3000', 'interrupted', '']
    ])

    // A new process reads the same file and posts what the last one could not, in order.
    accept = true
    await posts().flush()
    expect(saved).toEqual([])
    expect(posted.slice(-2)).toEqual([
      {
        thread: 'repo-7:42',
        postId: 'turn:chat:s1:1000',
        kind: 'answer',
        text: 'Done.',
        botName: 'Helper'
      },
      {
        thread: 'repo-7:42',
        postId: 'turn:chat:s1:3000',
        kind: 'interrupted',
        text: '',
        botName: 'Helper'
      }
    ])
  })

  it('starts only the bot an event names, each in its own conversation', async () => {
    const named = (names: string[], key: string) => ({ ...MENTION, key, mentions: names })
    const { made } = provider([
      { events: [named(['other'], 'c-1'), named(['Helper', 'Other'], 'c-2'), named([], 'c-3')] }
    ])
    const runs: [string, string, string | undefined][] = []
    const checker = new LocalEventChecker({
      providers: async () => [made],
      automations: () => [
        AUTOMATION,
        { ...AUTOMATION, id: 'auto-2', bot: { ...AUTOMATION.bot, botId: 'bot-2' } }
      ],
      bots: () => [
        { id: 'bot-1', name: 'Helper' },
        { id: 'bot-2', name: 'Other' }
      ],
      runForEvent: async (automationId, event) =>
        void runs.push([automationId, event.key, event.conversation?.externalId]),
      readCursor: () => undefined,
      writeCursor: () => {},
      now: () => 0
    })
    await checker.tick()
    expect(runs).toEqual([
      ['auto-2', 'tracker:c-1', 'tracker:bot-2:repo-7:42'],
      ['auto-1', 'tracker:c-2', 'tracker:bot-1:repo-7:42'],
      ['auto-2', 'tracker:c-2', 'tracker:bot-2:repo-7:42']
    ])
  })

  it('owes a run result to its thread like an answer: kept on disk until the provider took it', async () => {
    let saved: PendingLocalPost[] = []
    let accept = false
    const { made, posted } = provider([], () =>
      accept ? { ok: true } : { ok: false, retry: true }
    )
    const posts = () =>
      new LocalTurnPosts({
        providers: async () => [made],
        readPending: () => saved,
        writePending: (next) => (saved = next),
        botNameOf: (conversation) =>
          conversation.externalId.startsWith('tracker:bot-1:') ? 'Helper' : undefined,
        now: () => 10
      })
    const result = {
      conversation: { source: 'local', externalId: 'tracker:bot-1:repo-7:42' },
      replyId: 'run-result:r-2',
      kind: 'result' as const,
      text: 'Second answer.'
    }
    // The provider is down when the run ends: the run is told its result is on its way.
    expect(await replyInLocalThread(result, posts())).toEqual({ ok: true })
    await posts().flush()
    expect(saved.map(({ provider: id, post }) => [id, post.postId])).toEqual([
      ['tracker', 'result:run-result:r-2']
    ])

    // A new process finds it owed and posts it, signed as the conversation's bot.
    accept = true
    await posts().flush()
    expect(saved).toEqual([])
    expect(posted.at(-1)).toEqual({
      thread: 'repo-7:42',
      postId: 'result:run-result:r-2',
      kind: 'result',
      text: 'Second answer.',
      botName: 'Helper'
    })
  })

  it('has an owed post on disk before its provider is asked, for the next process to find', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'local-sources-'))
    try {
      const path = join(dir, 'state.json')
      const file = new LocalSourceStateFile(path)
      await file.load()
      let onDiskWhenAsked: PendingLocalPost[] | null = null
      const { made } = provider([], () => ({ ok: false, retry: true }))
      const asked: LocalEventSourceProvider = {
        ...made,
        post: async (body) => {
          const reread = new LocalSourceStateFile(path)
          await reread.load()
          onDiskWhenAsked = reread.read().posts
          return made.post(body)
        }
      }
      const posts = new LocalTurnPosts({
        providers: async () => [asked],
        readPending: () => file.read().posts,
        writePending: (next) => file.update((state) => (state.posts = next)),
        persisted: () => file.saved(),
        botNameOf: () => undefined,
        now: () => 10
      })
      posts.queue('tracker', { thread: 'repo-7:42', postId: 'p-1', kind: 'answer', text: 'Done.' })
      file.update((state) => (state.cursors.tracker = 'c9'))
      await posts.flush()
      expect(onDiskWhenAsked).toEqual([
        {
          provider: 'tracker',
          queuedAt: 10,
          post: { thread: 'repo-7:42', postId: 'p-1', kind: 'answer', text: 'Done.' }
        }
      ])
      await file.saved()
      const next = new LocalSourceStateFile(path)
      await next.load()
      expect(next.read()).toEqual({ cursors: { tracker: 'c9' }, posts: onDiskWhenAsked })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
