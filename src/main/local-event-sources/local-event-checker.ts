// Local sources' rules ride the host's automation tick: each provider some enabled rule names is
// asked for its new events, which are matched here and started like any connector event.
import type { AutomationRunEvent } from '../../shared/automation-event-triggers'
import type { Automation } from '../../shared/automations/automation-definition'
import type { Bot } from '../../shared/bot-types'
import {
  isLocalTrigger,
  type AutomationLocalTrigger
} from '../../shared/local-event-sources/automation-local-triggers'
import { matchesLocalTrigger } from '../../shared/local-event-sources/local-trigger-match'
import {
  LOCAL_CONVERSATION_SOURCE,
  localConversationId
} from '../../shared/local-event-sources/local-conversation'
import type { LocalSourceEvent } from '../../shared/local-event-sources/local-event-source-contract'
import type { LocalEventSourceProvider } from './local-event-source-provider'

// The same pauses as the Google checker: a rate limit short, an outage longer, doubling to a cap.
const MAX_BACKOFF_MS = 30 * 60_000
const RATE_LIMIT_BACKOFF_MS = 60_000
const ERROR_BACKOFF_MS = 5 * 60_000

export type LocalEventCheckerDeps = {
  providers(): Promise<readonly LocalEventSourceProvider[]>
  automations(): readonly Pick<Automation, 'id' | 'enabled' | 'bot' | 'on'>[]
  bots(): readonly Pick<Bot, 'id' | 'name'>[]
  runForEvent(automationId: string, event: AutomationRunEvent): Promise<unknown>
  /** Where each provider's last poll said it had read to. */
  readCursor(provider: string): string | undefined
  writeCursor(provider: string, cursor: string): void
  now(): number
}

type Target = { automationId: string; botId: string; rule: AutomationLocalTrigger }

/** Why a provider last could not be read; shown where its sign-in is asked for. */
export type LocalEventSourceStanding = {
  unavailable: 'auth' | 'rate_limited' | 'error'
  message?: string
}

export function localRuleTargets(
  automations: LocalEventCheckerDeps['automations'] extends () => infer List ? List : never,
  bots: readonly Pick<Bot, 'id'>[]
): Target[] {
  return automations.flatMap((automation) => {
    const botId = automation.bot?.botId
    return automation.enabled && botId && bots.some((bot) => bot.id === botId)
      ? (automation.on ?? [])
          .filter(isLocalTrigger)
          .map((rule) => ({ automationId: automation.id, botId, rule }))
      : []
  })
}

/** The run event a provider's event starts a rule with; its key is the provider's, so one run each. */
export function localRunEvent(
  target: Pick<Target, 'rule' | 'botId'>,
  provider: string,
  event: LocalSourceEvent
): AutomationRunEvent {
  const conversation: AutomationRunEvent['conversation'] | null = event.thread
    ? {
        source: LOCAL_CONVERSATION_SOURCE,
        externalId: localConversationId(provider, target.botId, event.thread)
      }
    : null
  return {
    triggerId: target.rule.id,
    source: 'local',
    event: 'event',
    key: `${provider}:${event.key}`,
    occurredAt: event.occurredAt,
    local: { provider, kind: event.kind },
    ...(event.subject ? { subject: event.subject } : {}),
    ...(event.actor ? { actor: event.actor } : {}),
    ...(event.actorId ? { actorId: event.actorId } : {}),
    ...((event.placeName ?? event.place) ? { place: event.placeName ?? event.place } : {}),
    ...(event.url ? { url: event.url } : {}),
    ...(event.text ? { text: event.text } : {}),
    ...(conversation
      ? {
          conversation,
          // No cloud records who owns a local thread: this machine's own link table does, per bot
          // (the conversation names its bot). That bot's chat still linked to the thread takes its
          // next event, so a run that is still working keeps
          // the thread and its final answer; with no such chat the run takes the thread as before.
          threadOwner: { conversation, actsFor: null }
        }
      : {})
  }
}

export class LocalEventChecker {
  private checking = false
  private stopped = false
  private readonly backoff = new Map<string, { until: number; failures: number }>()
  private readonly standings = new Map<string, LocalEventSourceStanding>()

  constructor(private readonly deps: LocalEventCheckerDeps) {}

  /** One check, unless the last is still running. */
  tick(): Promise<void> {
    if (this.checking || this.stopped) {
      return Promise.resolve()
    }
    this.checking = true
    return this.check()
      .catch((error: unknown) => console.warn('[local-sources] check failed', error))
      .finally(() => {
        this.checking = false
      })
  }

  stop(): void {
    this.stopped = true
  }

  standing(provider: string): LocalEventSourceStanding | null {
    return this.standings.get(provider) ?? null
  }

  private async check(): Promise<void> {
    const targets = localRuleTargets(this.deps.automations(), this.deps.bots())
    if (targets.length === 0) {
      return
    }
    const providers = await this.deps.providers()
    // Providers are read side by side: one that is slow or down never delays another.
    await Promise.all(
      providers.map(async (provider) => {
        const mine = targets.filter(({ rule }) => rule.provider === provider.description.id)
        if (mine.length > 0) {
          await this.checkProvider(provider, mine)
        }
      })
    )
  }

  private pause(id: string, limited: boolean): void {
    const failures = (this.backoff.get(id)?.failures ?? 0) + 1
    const base = limited ? RATE_LIMIT_BACKOFF_MS : ERROR_BACKOFF_MS
    this.backoff.set(id, {
      failures,
      until: this.deps.now() + Math.min(base * 2 ** (failures - 1), MAX_BACKOFF_MS)
    })
  }

  private async checkProvider(
    provider: LocalEventSourceProvider,
    targets: Target[]
  ): Promise<void> {
    const { id } = provider.description
    const paused = this.backoff.get(id)
    if (paused && this.deps.now() < paused.until) {
      return
    }
    const bots = this.deps.bots()
    const everywhere = targets.some(({ rule }) => !rule.in?.length)
    let polled
    try {
      polled = await provider.poll({
        kinds: [...new Set(targets.map(({ rule }) => rule.kind))].sort(),
        places: everywhere ? [] : [...new Set(targets.flatMap(({ rule }) => rule.in ?? []))].sort(),
        mentions: [
          ...new Set(
            targets.flatMap(({ botId }) => bots.find((bot) => bot.id === botId)?.name ?? [])
          )
        ].sort(),
        ...(this.deps.readCursor(id) === undefined ? {} : { cursor: this.deps.readCursor(id) })
      })
    } catch (error) {
      this.pause(id, false)
      this.standings.set(id, { unavailable: 'error' })
      if (this.backoff.get(id)?.failures === 1) {
        console.warn(`[local-sources] ${id} could not be read; backing off`, error)
      }
      return
    }
    if (polled.unavailable) {
      this.pause(id, polled.unavailable === 'rate_limited')
      this.standings.set(id, {
        unavailable: polled.unavailable,
        ...(polled.message ? { message: polled.message } : {})
      })
    } else {
      this.backoff.delete(id)
      this.standings.delete(id)
    }
    for (const event of polled.events) {
      for (const target of targets) {
        if (this.stopped) {
          return
        }
        const botName = bots.find((bot) => bot.id === target.botId)?.name
        if (matchesLocalTrigger(target.rule, id, event, botName)) {
          // A run that could not start is the runtime's to report; the next event still starts.
          await this.deps
            .runForEvent(target.automationId, localRunEvent(target, id, event))
            .catch((error: unknown) =>
              console.warn(`[local-sources] ${id} event did not start its run`, error)
            )
        }
      }
    }
    // Kept only now: a quit before here polls the same events again, and their keys start no
    // second run.
    if (polled.cursor !== undefined) {
      this.deps.writeCursor(id, polled.cursor)
    }
  }
}
