// What a local event source provider (a plugin's worker on this machine) and Orca say to each
// other. The provider reads its service itself and hands Orca events; Orca matches them against the
// automations' rules, starts runs, and hands back what a turn answered for the provider to post.
// Nothing here goes to Orca Cloud.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { LOCAL_EVENT_SOURCE_ID_PATTERN } from './local-event-source-id-pattern'

/** The plugin commands a provider registers; Orca calls them by these ids. */
export const LOCAL_EVENT_SOURCE_COMMANDS = {
  describe: 'eventSource.describe',
  poll: 'eventSource.poll',
  post: 'eventSource.post'
} as const

const Id = () => z.string().regex(LOCAL_EVENT_SOURCE_ID_PATTERN)
const Text = (max: number) => z.string().max(max)

/** A provider's answer to `eventSource.describe`. */
export const LocalEventSourceDescription = lazyZodSchema(() =>
  z.object({
    /** Names the provider in rules (`local.<id>.<kind>`) and conversation ids. */
    id: Id(),
    name: Text(64).min(1),
    /** The event kinds its rules may listen for. */
    kinds: z.array(Id()).min(1).max(40)
  })
)
export type LocalEventSourceDescription = z.infer<typeof LocalEventSourceDescription>

export const LocalSourceEvent = lazyZodSchema(() =>
  z.object({
    /** The provider's id for the event; one run per key. */
    key: Text(256).min(1),
    kind: Id(),
    occurredAt: z.number().int().nonnegative(),
    /** The provider's id for the thread the event came in; a run that answers there links to it. */
    thread: Text(256).min(1).optional(),
    /** What later events fold into: the item the event is about. */
    subject: Text(256).optional(),
    /** Where it happened, as rules' `in` names it; `placeName` is for reading. */
    place: Text(256).optional(),
    placeName: Text(256).optional(),
    actor: Text(256).optional(),
    actorId: Text(256).optional(),
    fromOwner: z.literal(true).optional(),
    /** Which of the poll's `mentions` names the event addresses. When present, only rules of bots
     *  so named start: naming one bot must not wake another that listens for the same kind. */
    mentions: z.array(Text(256)).max(40).optional(),
    url: Text(2048).optional(),
    text: Text(16_384).optional()
  })
)
export type LocalSourceEvent = z.infer<typeof LocalSourceEvent>

/** What `eventSource.poll` is asked: only what some enabled rule listens for. */
export type LocalEventSourcePollInput = {
  kinds: string[]
  /** Places rules name; empty when a rule listens everywhere the provider reads. */
  places: string[]
  /** Names that address a bot there, for a provider that tells a mention from a comment. */
  mentions: string[]
  /** Where the provider's last answer said it had read to; absent on the first poll. Orca keeps it
   *  only after that answer's events reached their rules, so an event is never skipped. */
  cursor?: string
}

export const LocalEventSourcePollOutput = lazyZodSchema(() =>
  z.object({
    events: z.array(LocalSourceEvent).max(200),
    /** Where it has read to, in its own words; handed back on the next poll. */
    cursor: Text(262_144).optional(),
    /** The provider can't read now. `auth`: its own sign-in ended; `rate_limited`: asked too often. */
    unavailable: z.enum(['auth', 'rate_limited', 'error']).optional(),
    message: Text(512).optional()
  })
)
export type LocalEventSourcePollOutput = z.infer<typeof LocalEventSourcePollOutput>

/** A line-anchored note, as `bot reply --note` reads one. */
export type LocalSourceNote = { path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string }

/** What `eventSource.post` is asked to put in a thread. */
export type LocalSourcePost = {
  thread: string
  /** Names this post across retries, so a provider can tell it already posted it. */
  postId: string
  /** `interrupted`: the turn was cut by a restart and has no answer; `text` is then empty. */
  kind: 'answer' | 'result' | 'reply' | 'interrupted' | 'failed'
  text: string
  /** The bot the post speaks for, so the provider can sign it. */
  botName?: string
  notes?: LocalSourceNote[]
}

export const LocalEventSourcePostOutput = lazyZodSchema(() =>
  z.union([
    z.object({ ok: z.literal(true) }),
    z.object({ ok: z.literal(false), retry: z.boolean(), message: Text(512).optional() })
  ])
)
export type LocalEventSourcePostOutput = z.infer<typeof LocalEventSourcePostOutput>
